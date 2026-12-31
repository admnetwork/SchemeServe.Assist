#!/usr/bin/env python3
"""Refuses a heavy command, such as a full test suite or a build, that does not go through run-heavy.sh.

A PreToolUse hook gives one JSON object on stdin. An answer goes to stdout. No answer means that the command runs.

  block-heavy.py                                      # the hook
  block-heavy.py --count <folder> [--days <n>] [--dir <folder>] [--show]
      # Reads the session records (.jsonl) in a folder and counts the matches. It changes nothing. --dir names the folder
      # in which it counts test files. --show also gives each command that a pattern matched. Keep that output local,
      # because a command can hold a secret.

"heavyCommands" in .agent/harness.config.json says what is heavy. Without it, the hook does nothing:
  stage     off, log, warn, or block
  maxFiles  the highest number of files of a light run
  commands  a list of patterns:
    kind      suite, typecheck, build, or e2e
    command   the first words of the command, such as "vitest" or "pnpm test". Put no npx, "run", or path in it.
    files     names of test files, such as "*.test.ts". Then a run is heavy only above maxFiles. Without it, each run is.
    unless    options, or first arguments, that make the command light, such as "--list". A name with * fits any argument.
    ownQueue  true for a script that joins the queue by itself. The main session can start it directly.

The matcher reads the text of a command. It does not see what a script on disk starts, and it lets a command run when it
cannot know the selected files. A fault never stops a command: the hook says so, and the command runs.
"""
import fnmatch
import json
import os
import re
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
STAGES = ("off", "log", "warn", "block")
KINDS = {"suite": "test suite", "typecheck": "type check", "build": "build", "e2e": "end-to-end run"}
UNKNOWN = "\0"  # Stands for text that only the shell knows, such as the output of a command.
MANAGERS = ("pnpm", "npm", "yarn", "bun")
SHELLS = ("sh", "bash", "zsh", "dash", "ksh", "fish")
KEYWORDS = ("if", "then", "elif", "else", "do", "while", "until", "!", "{", "and", "or", "not", "begin")
# Commands that start the command in their arguments, with their options that take a value.
WRAPPERS = {
    "env": ("-u", "--unset", "-C", "--chdir"), "sudo": ("-u", "-g"), "nice": ("-n",), "ionice": ("-c", "-n"),
    "timeout": ("-s", "--signal", "-k", "--kill-after"), "stdbuf": ("-i", "-o", "-e"), "time": ("-f", "-o"),
    "xargs": ("-n", "-P", "-I", "-L", "-d", "-a", "-s"), "nohup": (), "setsid": (), "command": (), "exec": (), "builtin": (),
}
# Options of test runners and compilers that take a value in the next word.
VALUE_OPTIONS = ("-t", "--testNamePattern", "--reporter", "--exclude", "-c", "--config", "-p", "--project", "-r", "--root",
                 "--dir", "--shard", "--maxWorkers", "--environment", "--outputFile", "--pool", "--testTimeout")
# Options of test runners that take no value from the next word. Each other option takes it, also when it is a file name.
# vitest knows an option without a value only in this form: "--disable-console-intercept a.test.ts" loses the file name.
FLAGS = ("-w", "--watch", "--run", "--ui", "--open", "--dom", "--coverage", "--coverage.enabled", "--isolate", "--globals",
         "--silent", "--cache", "--typecheck", "--typecheck.enabled", "--typecheck.only", "--browser.enabled",
         "--browser.headless", "--hideSkippedTests", "--fileParallelism", "--passWithNoTests", "--logHeapUsage",
         "--detectAsyncLeaks", "--allowOnly", "--dangerouslyIgnoreUnhandledErrors", "--sinceLastRun", "--lastFailed",
         "--sequence.shuffle", "--sequence.concurrent", "--expandSnapshotDiff", "--disableConsoleIntercept",
         "--fsModuleCache", "--printConsoleTrace", "--includeTaskLocation", "--clearScreen", "--clearCache", "--standalone",
         "--strictTags", "--sharedViteServer", "--injectCjsGlobals", "--expect.requireAssertions",
         "-i", "--runInBand", "--ci", "--verbose")  # the last four are options of jest
ASSIGNMENT = re.compile(r"([A-Za-z_]\w*)\+?=(.*)", re.S)
SKIPPED_FOLDERS = ("node_modules", "dist")


class Word(object):
    """One word of a command, with its place in the source. glob: a part without quotes can hold a pattern."""

    def __init__(self, text, start, glob):
        self.text, self.start, self.glob = text, start, glob


class Scanner(object):
    """Reads a shell script in order, and finds each heavy command in it."""

    def __init__(self, settings, folder, count_folder=None):
        self.settings = settings
        self.folder = folder  # None when it is not known
        self.count_folder = count_folder
        self.env = {"HOME": os.path.expanduser("~")}
        self.queued = False
        self.depth = 0
        self.outer = None  # the source of the command that the agent wrote, around each wrapper
        self.functions = {}  # the text, the place of the body, and the dialect of each shell function
        self.scripts = {}  # the text of each file that a heredoc wrote
        self.active = []  # the functions and scripts that run now
        self.given = []  # the arguments of the last one
        self.found = []
        self.lost = None  # an option of the last match and the file name that it took as its value

    # --- the shell syntax

    def script(self, text, fish=False):
        """Reads a script inside a script, such as the text after -c."""
        self.depth += 1
        if self.depth > 20:
            raise ValueError("too many commands inside commands")
        folder, env = self.folder, dict(self.env)
        self.scan(text, 0, None, fish)
        self.folder, self.env = folder, env
        self.depth -= 1

    def call(self, name, body, arguments):
        """Reads the body of a function or a script with its arguments."""
        if name in self.active:
            return
        text, at, fish = body
        folder, env, outer, given = self.folder, dict(self.env), self.outer, self.given
        self.arguments([word.text for word in arguments])
        self.active.append(name)
        self.outer = None  # A refusal must name the command in the body, because the queue cannot start a function.
        self.scan(text, at, None, fish, block=at > 0)
        self.active.pop()
        self.folder, self.env, self.outer, self.given = folder, env, outer, given

    def arguments(self, texts):
        self.given = texts
        self.env.update({"*": " ".join(texts), "@": " ".join(texts), "argv": " ".join(texts)})
        self.env.update((str(n), texts[n - 1] if n <= len(texts) else "") for n in range(1, 10))

    def scan(self, text, i, stop, fish, collect=None, block=False):
        """Reads commands from place i up to the character stop, or to the end of a { block }. Gives the place after it."""
        words, stdin, target, skips, braces_open, done = [], None, None, {}, 0, False
        parts, start, quoted, glob, drop = [], None, False, False, False
        size = len(text)

        def end_word():
            nonlocal parts, start, quoted, glob, drop, target
            if start is not None and drop:
                target, drop = "".join(parts), False
            elif start is not None:
                words.append(Word("".join(parts), start, glob))
            parts, start, quoted, glob = [], None, False, False

        def end_command(end):
            nonlocal words, stdin, target, drop, braces_open, done
            end_word()
            if block and words:
                if words[0].text == "}":
                    braces_open -= 1
                    done = braces_open <= 0
                for word in words:
                    if word.text not in KEYWORDS:
                        break
                    braces_open += word.text == "{"
            if collect is not None:
                collect.extend(words)
            elif words:
                self.command(words, text, end, stdin, target, fish)
            words, stdin, target, drop = [], None, None, False

        def nested(at, closing):
            folder, env = self.folder, dict(self.env)
            at = self.scan(text, at, closing, fish)
            self.folder, self.env = folder, env
            return at

        def expand(at):
            """Reads one $ expansion. Gives its value and the place after it."""
            if text.startswith("$((", at):
                close = text.find("))", at)
                return UNKNOWN, size if close < 0 else close + 2
            if text.startswith("$(", at):
                close = nested(at + 2, ")")
                return listing(text[at + 2:close - 1]), close
            match = re.compile(r"\$(?:\{(\w+)(?:\[[@*]\])?\}|([A-Za-z_]\w*|[1-9@*]))").match(text, at)
            if match:
                return self.env.get(match.group(1) or match.group(2), UNKNOWN), match.end()
            if text.startswith("${", at):
                close = text.find("}", at)
                return UNKNOWN, size if close < 0 else close + 1
            if at + 1 < size and text[at + 1] in "#?$!-0":
                return UNKNOWN, at + 2
            return "$", at + 1

        def add_split(value, at):
            """Adds a value that the shell splits at each space."""
            nonlocal start, glob
            pieces = value.split() if value.strip() else [value]
            for piece in pieces[:-1]:
                parts.append(piece)
                glob = glob or any(sign in piece for sign in "*?[")
                end_word()
                start = at
            parts.append(pieces[-1])
            glob = glob or any(sign in pieces[-1] for sign in "*?[")

        def backtick(at):
            close = at + 1
            while close < size and text[close] != "`":
                close += 2 if text[close] == "\\" else 1
            self.script(text[at + 1:close].replace("\\`", "`"), fish)
            return close + 1

        while i < size and not done:
            c = text[i]
            if c == stop and c != "`":
                end_command(i)
                return i + 1
            if c == "\n":
                end_command(i)
                i = skips.get(i, i + 1)
            elif c in " \t\r":
                end_word()
                i += 1
            elif c == "\\":
                if text.startswith("\\\n", i):
                    i += 2
                    continue
                start = i if start is None else start
                parts.append(text[i + 1:i + 2])
                i += 2
            elif c == "'" or text.startswith("$'", i):
                start = i if start is None else start
                ansi = c == "$"
                i += 2 if ansi else 1
                while True:
                    if i >= size:
                        raise ValueError("a quote has no end")
                    if text[i] == "'":
                        break
                    if text[i] == "\\" and (ansi or (fish and text[i + 1:i + 2] in ("'", "\\"))):
                        i += 1
                    parts.append(text[i:i + 1])
                    i += 1
                i += 1
                quoted = True
            elif c == '"':
                start = i if start is None else start
                i += 1
                while True:
                    if i >= size:
                        raise ValueError("a quote has no end")
                    c = text[i]
                    if c == '"':
                        break
                    if c == "\\":
                        after = text[i + 1:i + 2]
                        if after != "\n":
                            parts.append(after if after in '$`"\\' else "\\" + after)
                        i += 2
                    elif c == "$":
                        value, at = expand(i)
                        if text[i:at].endswith(("[@]}", "$@")):
                            add_split(value, i)
                        else:
                            parts.append(value)
                        i = at
                    elif c == "`" and not fish:
                        i = backtick(i)
                        parts.append(UNKNOWN)
                    else:
                        parts.append(c)
                        i += 1
                i += 1
                quoted = True
            elif c == "`" and not fish:
                start = i if start is None else start
                i = backtick(i)
                parts.append(UNKNOWN)
            elif c == "$":
                start = i if start is None else start
                value, at = expand(i)
                add_split(value, i)
                i = at
            elif c == "#" and start is None:
                close = text.find("\n", i)
                i = size if close < 0 else close
            elif c in "<>" or (c == "&" and text.startswith("&>", i)):
                if text.startswith(("<(", ">("), i):
                    start = i if start is None else start
                    i = nested(i + 2, ")")
                    parts.append(UNKNOWN)
                    continue
                if start is not None and "".join(parts).isdigit():
                    parts, start = [], None  # the number of a file descriptor
                end_word()
                heredoc = re.compile(r"<<(-?)[ \t]*(?:'([^'\n]*)'|\"([^\"\n]*)\"|\\?([^\s;&|<>()]+))").match(text, i)
                if heredoc and not text.startswith("<<<", i) and not fish:
                    mark = next(group for group in heredoc.groups()[1:] if group is not None)
                    i = heredoc.end()
                    line = text.find("\n", i)
                    if line < 0:
                        continue
                    body = skips.get(line, line + 1)
                    tabs = r"\t*" if heredoc.group(1) else ""
                    close = re.compile("^" + tabs + re.escape(mark) + r"(?=\)?[ \t]*$)", re.M).search(text, body)
                    stdin = text[body:close.start()] if close else text[body:]
                    skips[line] = close.end() if close else size
                    continue
                while i < size and text[i] in "<>&|":
                    i += 1
                if text[i:i + 1] == "-":
                    i += 1
                else:
                    drop = True  # the next word is the target of the redirection
            elif c in ";&|":
                end_command(i)
                i += 1
            elif c == "(":
                if start is not None and not quoted and re.match(r"\w+\+?=$", "".join(parts)):
                    items = []
                    i = self.scan(text, i + 1, ")", fish, items)
                    parts.append(" ".join(item.text for item in items))
                elif fish and (words or start is not None):
                    start = i if start is None else start
                    at = nested(i + 1, ")")
                    add_split(listing(text[i + 1:at - 1]), i)
                    i = at
                elif start is not None and re.match(r"\s*\)", text[i + 1:i + 20]):
                    i = text.index(")", i) + 1
                    self.functions["".join(parts)] = (text, i, fish)
                    parts, start, words = [], None, []
                else:
                    end_command(i)
                    i = nested(i + 1, ")")
            elif c == ")":
                end_command(i)
                i += 1
            else:
                if c in "*?[{":
                    glob = True
                start = i if start is None else start
                parts.append(c)
                i += 1
        if done:
            return i
        end_command(size)
        return size

    # --- one command

    def command(self, words, text, end, stdin, target, fish):
        queued, folder = self.queued, self.folder
        own = self.outer is None
        if words[0].text == "function" and len(words) > 2 and words[2].text == "{":
            self.functions[words[1].text] = (text, words[2].start, fish)
            words = words[2:]
        while words:
            match = ASSIGNMENT.match(words[0].text)
            if match:
                if len(words) == 1:
                    self.env[match.group(1)] = match.group(2)
                if own and self.outer is None:
                    self.outer = "env " + text[words[0].start:end].strip()
                words = words[1:]
            elif words[0].text in KEYWORDS or (words[0].text == "time" and len(words) > 1 and words[1].text[:1] != "-"):
                words = words[1:]
            else:
                break
        if words:
            if own and self.outer is None:
                self.outer = text[words[0].start:end].strip()
            if stdin is not None and words[0].text in ("cat", "tee"):
                self.scripts[target or words[-1].text] = stdin
            self.simple(words, stdin, fish)
        self.queued = queued
        if not words or os.path.basename(words[0].text) not in ("cd", "pushd"):
            self.folder = folder
        if own:
            self.outer = None

    def simple(self, words, stdin, fish):
        """Reads through each wrapper, up to the command that does the work."""
        while words:
            name = os.path.basename(words[0].text)
            if self.match(words):
                return
            rest = words[1:]
            if words[0].text in self.functions:
                return self.call(name, self.functions[words[0].text], rest)
            if words[0].text in self.scripts and name.endswith((".sh", ".fish")):
                return self.call(name, (self.scripts[words[0].text], 0, name.endswith(".fish")), rest)
            first = rest[0].text if rest else ""
            if name in ("cd", "pushd"):
                targets = [word.text for word in rest if not word.text.startswith("-")]
                self.go(targets[0] if targets else None)
                return
            if name in ("export", "local", "declare", "typeset", "readonly"):
                for word in rest:
                    match = ASSIGNMENT.match(word.text)
                    if match:
                        self.env[match.group(1)] = match.group(2)
                return
            if name == "set" and fish:
                values = [word.text for word in rest if not word.text.startswith("-")]
                if values:
                    self.env[values[0]] = " ".join(values[1:])
                return
            if name == "for" and len(rest) > 1:
                # Each turn has one item. The first one stands for all of them.
                self.env[first] = rest[2].text if len(rest) > 2 else UNKNOWN
                return
            if name == "shift" and self.active:
                return self.arguments(self.given[int(first) if first.isdigit() else 1:])
            if name == "eval":
                return self.script(" ".join(word.text for word in rest), fish)
            if name == "run-heavy.sh":
                marks = [n for n, word in enumerate(rest) if word.text == "--"]
                if not marks:
                    return
                self.queued = True
                words = rest[marks[0] + 1:]
            elif name in WRAPPERS:
                words = self.skip_options(rest, WRAPPERS[name])
                if name == "timeout":
                    words = words[1:]
                if name == "env":
                    while words and ASSIGNMENT.match(words[0].text):
                        words = words[1:]
                if name == "xargs" and words:
                    words = words + [Word(UNKNOWN, words[0].start, False)]
            elif name in SHELLS:
                words = self.shell(name, rest, stdin)
            elif name in ("npx", "bunx", "pnpx"):
                words = self.skip_options(rest, ("-p", "--package"))
            elif name in MANAGERS:
                words = self.manager(name, rest)
            elif name in ("node", "python", "python3") and first and not first.startswith("-"):
                words = rest
            else:
                return

    def skip_options(self, words, with_value):
        while words and words[0].text.startswith("-"):
            option, words = words[0].text, words[1:]
            if option == "--":
                break
            if option in with_value:
                words = words[1:]
        return words

    def shell(self, name, words, stdin):
        """Gives the words of a script file. Reads the script when it is in an argument or on stdin."""
        while words and words[0].text.startswith("-"):
            option, words = words[0].text, words[1:]
            if re.match(r"-[a-zA-Z]*c$|--command$", option) and words:
                self.script(words[0].text, name == "fish")
                return []
            if option in ("-o", "-O", "-C"):
                words = words[1:]
            if option == "-s":
                words = []
        if words and words[0].text in self.scripts:
            self.call(words[0].text, (self.scripts[words[0].text], 0, name == "fish"), words[1:])
            return []
        if not words and stdin:
            self.script(stdin, name == "fish")
        return words

    def manager_words(self, words):
        """Splits the words of a package manager into its folder and the words of the script."""
        folder = None
        while words and words[0].text.startswith("-"):
            option, words = words[0].text, words[1:]
            if option in ("-C", "--dir", "--prefix", "--cwd") and words:
                folder, words = words[0].text, words[1:]
            elif option in ("-F", "--filter", "-w", "--workspace"):
                words = words[1:]
        return folder, words

    def manager(self, name, words):
        folder, words = self.manager_words(words)
        if folder is not None:
            self.go(folder)
        if words and words[0].text in ("exec", "x", "dlx"):
            return self.skip_options(words[1:], ("-p", "--package"))
        return words  # "pnpm vitest" starts the tool of the project, when the project has no script with that name

    def go(self, target):
        if target is None:
            self.folder = self.env["HOME"]
        elif UNKNOWN in target or target == "-" or (self.folder is None and not target.startswith(("/", "~"))):
            self.folder = None
        else:
            self.folder = os.path.normpath(os.path.join(self.folder or "/", os.path.expanduser(target)))

    # --- heavy or not

    def match(self, words):
        """Compares the words with each pattern. Gives True when one fits, also when the run is light."""
        texts = [word.text for word in words]
        base = os.path.basename(texts[0])
        folder = self.folder
        if base in MANAGERS:
            manager_folder, rest = self.manager_words(words[1:])
            if rest and rest[0].text in ("run", "run-script"):
                rest = self.manager_words(rest[1:])[1]
            words = [Word(MANAGERS[0], 0, False)] + rest
            texts = [word.text for word in words]
            if manager_folder is not None:
                self.go(manager_folder)
        names = (texts[0], base, re.sub(r"\.[cm]?js$", "", base))
        for entry in self.settings["commands"]:
            pattern = entry["words"]
            if pattern[0] not in names or texts[1:len(pattern)] != pattern[1:]:
                continue
            arguments = words[len(pattern):]
            while arguments and arguments[0].text in ("--", "run", "watch", "dev"):
                arguments = arguments[1:]
            self.lost = None
            result, files = self.weigh(entry, arguments)
            if result == "heavy":
                result = "own-queue" if entry["ownQueue"] else "in-queue" if self.queued else "outside-queue"
            self.found.append({"kind": entry["kind"], "command": entry["command"], "result": result, "files": files,
                               "outer": self.outer, "lost": self.lost, "takesFiles": bool(entry["files"])})
            self.folder = folder
            return True
        self.folder = folder
        return False

    def weigh(self, entry, words):
        """Gives heavy, light, or unknown, and the number of files, if the hook counted them."""
        texts = [word.text for word in words]
        for sign in ("--help", "-h", "--version") + tuple(entry["unless"]):
            if "*" in sign:
                light = any(fnmatch.fnmatch(text, sign) for text in texts if not text.startswith("-"))
            else:
                light = sign in (texts if sign.startswith("-") else texts[:1])
            if light:
                return "light", None
        if not entry["files"]:
            return "heavy", None
        folder = self.count_folder or self.folder
        filters, excludes, unknown = [], [], False
        n = 0
        while n < len(words):
            word = words[n]
            n += 1
            if not word.text.startswith("-"):
                if UNKNOWN in word.text:
                    unknown = True
                elif word.text != "--":
                    filters.append(word)
                continue
            option, equals, value = word.text.partition("=")
            if not equals:
                if n >= len(words) or words[n].text.startswith("-"):
                    continue
                if option in FLAGS or option.startswith("--no-"):
                    continue
                value = words[n].text
                if option not in VALUE_OPTIONS and UNKNOWN in value:
                    continue  # more than one word is possible here
                is_test = any(fnmatch.fnmatch(os.path.basename(value), name) for name in entry["files"])
                if is_test or ("/" in value and option not in VALUE_OPTIONS):
                    self.lost = (option, value)
                n += 1
            if option in ("--root", "-r", "--dir"):
                if UNKNOWN in value:
                    folder = None
                elif folder and not self.count_folder:
                    folder = os.path.normpath(os.path.join(folder, value))
            elif option == "--exclude":
                excludes.append(value)
            elif option in ("--config", "-c", "--project", "-p"):
                # The settings of another project select other files.
                if UNKNOWN in value or (os.path.isabs(value) and not (folder and value.startswith(folder + "/"))):
                    unknown = True
        files = list_files(folder, entry["files"], excludes) if folder else None
        limit = self.settings["maxFiles"]
        if files is None:
            if filters or unknown:
                return "unknown", None
            return "heavy", None
        chosen = set() if filters or unknown else files
        for word in filters:
            chosen.update(select(files, word, folder))
        if len(chosen) > limit:
            return "heavy", len(chosen)
        return ("unknown" if unknown else "light"), len(chosen)


def listing(script):
    """Gives the names that a substitution such as $(ls src/*.test.ts) lists, or UNKNOWN for each other command."""
    match = re.match(r"\s*(?:ls|echo)\s([^|;&$()<>`'\"\\\n]+)$", script)
    names = [name for name in match.group(1).split() if not name.startswith("-")] if match else []
    return " ".join(names) or UNKNOWN


def list_files(folder, names, excludes):
    """Gives the paths of the test files in a folder, or None when the folder is not there."""
    if not os.path.isdir(folder):
        return None
    pattern = re.compile("|".join(fnmatch.translate(name) for name in names))
    found = []
    for top, folders, files in os.walk(folder):
        folders[:] = [name for name in folders if name not in SKIPPED_FOLDERS and not name.startswith(".")]
        inside = os.path.relpath(top, folder)
        for name in files:
            if pattern.match(name):
                path = name if inside == "." else inside + "/" + name
                if not any(fnmatch.fnmatch(path, rule) or fnmatch.fnmatch(path, rule.rstrip("/") + "/*") for rule in excludes):
                    found.append(path)
    return found


def braces(text):
    match = re.search(r"\{([^{}]*,[^{}]*)\}", text)
    if not match:
        return [text]
    return [each for part in match.group(1).split(",") for each in braces(text[:match.start()] + part + text[match.end():])]


def select(files, word, folder):
    """Gives the files that one argument selects. A runner such as vitest matches an argument as a part of the path."""
    hits = []
    for text in braces(word.text) if word.glob else [word.text]:
        text = re.sub(r":\d+$", "", text)
        slash = "/" if text.endswith("/") else ""
        if os.path.isabs(text):
            text = os.path.relpath(text, folder)
        elif text.startswith("."):
            text = os.path.normpath(text)
        text = "" if text == "." else text.rstrip("/") + slash
        if word.glob and re.search(r"[*?\[]", text):
            # The shell makes a list of files and folders from the pattern.
            rule = re.escape(text).replace(r"\*\*", ".*").replace(r"\*", "[^/]*").replace(r"\?", "[^/]")
            rule = re.compile(rule.replace(r"\[", "[").replace(r"\]", "]") + "(/|$)")
            hits.extend(path for path in files if rule.match(path))
        else:
            hits.extend(path for path in files if text.lower() in path.lower())
    return hits


# --- the settings, the hook, and the count

def read_settings():
    """Gives the settings, or None when this project has none. Raises ValueError when they are wrong."""
    for name in ("harness.config.json", "harness-init-placeholder.config.json"):
        path = os.path.join(ROOT, ".agent", name)
        if os.path.isfile(path):
            break
    else:
        return None
    with open(path, encoding="utf-8") as file:
        settings = json.load(file).get("heavyCommands")
    if not settings:
        return None
    if settings.get("stage") not in STAGES:
        raise ValueError("heavyCommands.stage must be one of: " + ", ".join(STAGES))
    if not isinstance(settings.get("maxFiles", 0), int):
        raise ValueError("heavyCommands.maxFiles must be a whole number")
    commands = []
    for entry in settings.get("commands", []):
        if entry.get("kind") not in KINDS:
            raise ValueError("the kind of a heavy command must be one of: " + ", ".join(KINDS))
        words = entry["command"].split()
        if words[0] in MANAGERS:
            words[0] = MANAGERS[0]
        commands.append({"kind": entry["kind"], "command": entry["command"], "words": words, "files": entry.get("files", []),
                         "unless": entry.get("unless", []), "ownQueue": entry.get("ownQueue", False)})
    # The longest pattern wins, so "pnpm test" does not hide "pnpm test unit".
    commands.sort(key=lambda entry: -len(entry["words"]))
    return {"stage": settings["stage"], "maxFiles": settings.get("maxFiles", 0), "commands": commands}


def find(settings, command, folder, count_folder=None):
    """Gives each part of the command that fits a pattern."""
    # Most commands name no heavy command at all. This check keeps the hook fast for them.
    if not any(all(word in command for word in entry["words"][-1:]) for entry in settings["commands"]):
        return []
    scanner = Scanner(settings, folder, count_folder)
    scanner.scan(command, 0, None, False)
    return scanner.found


def refusal(match, sub_agent, limit):
    """Gives the reason to refuse a match, or None when it can run."""
    if match["result"] not in ("outside-queue", "in-queue", "own-queue"):
        return None
    what = '"%s" is a heavy command (%s%s).' % (
        match["command"], KINDS[match["kind"]], ", %d test files" % match["files"] if match["files"] is not None else "")
    if match["lost"]:
        what += ' The test runner took "%s" as the value of "%s", so it does not select that file.' % match["lost"][::-1]
        what += ' Put the file names directly after "%s".' % ("vitest run" if match["command"] == "vitest" else match["command"])
    if sub_agent and match["kind"] != "typecheck":
        light = " Run only the tests of the files that you changed, by name, with at most %d test files." % limit
        return what + (" A sub-agent does not run it, also not in the queue. The manager does one broad run after the finished"
                       " tasks are joined.") + (light if match["kind"] == "suite" else "") + (
                       " Say in your report that you did not run it.")
    if match["result"] != "outside-queue":
        return None
    tool = os.path.join(ROOT, ".agent", "tools", "run-heavy.sh")
    outer = match["outer"] or match["command"]
    reason = what + " Other sessions share this machine, so run it in the queue:\n" + tool + " -- " + outer
    if match["takesFiles"]:
        reason += "\nOr name the test files that you need, at most %d. Such a run needs no queue." % limit
    return reason


def write_log(match, sub_agent):
    """Adds one line to a local file. It holds the pattern and not the command, because a command can hold a secret."""
    folder = os.path.join(os.environ.get("XDG_STATE_HOME") or os.path.expanduser("~/.local/state"), "agent-heavy")
    os.makedirs(folder, exist_ok=True)
    line = {"time": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "project": ROOT, "subAgent": sub_agent}
    line.update((key, match[key]) for key in ("kind", "command", "result", "files"))
    with open(os.path.join(folder, "hook.jsonl"), "a", encoding="utf-8") as file:
        file.write(json.dumps(line) + "\n")


def answer(**fields):
    print(json.dumps({"hookSpecificOutput": dict(hookEventName="PreToolUse", **fields)}))


def hook():
    settings = read_settings()
    if settings is None or settings["stage"] == "off":
        return
    data = json.load(sys.stdin)
    command = (data.get("tool_input") or {}).get("command")
    if not isinstance(command, str):
        return
    # Claude Code gives agent_id only for a call of a sub-agent. agent_type can also name the main session.
    sub_agent = bool(data.get("agent_id"))
    reason = None
    for match in find(settings, command, data.get("cwd") or os.getcwd()):
        refused = refusal(match, sub_agent, settings["maxFiles"])
        if refused:
            write_log(match, sub_agent)
            reason = reason or refused
    if reason and settings["stage"] == "warn":
        answer(additionalContext="Warning, the command still runs. " + reason)
    elif reason and settings["stage"] == "block":
        answer(permissionDecision="deny", permissionDecisionReason=reason)


def count(arguments):
    folder, days, count_folder, show = arguments[0], None, None, False
    rest = arguments[1:]
    while rest:
        option = rest.pop(0)
        if option == "--show":
            show = True
        elif option == "--days":
            days = float(rest.pop(0))
        elif option == "--dir":
            count_folder = os.path.abspath(rest.pop(0))
        else:
            raise ValueError("unknown option " + option)
    settings = read_settings()
    if settings is None:
        raise ValueError("this project has no heavyCommands")
    since = "" if days is None else time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(time.time() - days * 86400))
    seen, results, faults = set(), {}, 0
    for top, _, names in os.walk(folder):
        for name in sorted(names):
            if not name.endswith(".jsonl"):
                continue
            with open(os.path.join(top, name), encoding="utf-8", errors="replace") as file:
                for line in file:
                    if '"Bash"' not in line:
                        continue
                    try:
                        record = json.loads(line)
                    except ValueError:
                        continue
                    content = (record.get("message") or {}).get("content")
                    if not isinstance(content, list) or record.get("timestamp", "") < since:
                        continue
                    for part in content:
                        if not isinstance(part, dict) or part.get("name") != "Bash" or part.get("id") in seen:
                            continue
                        command = (part.get("input") or {}).get("command")
                        if not isinstance(command, str):
                            continue
                        seen.add(part.get("id"))
                        sub_agent = bool(record.get("isSidechain"))
                        try:
                            found = find(settings, command, record.get("cwd"), count_folder)
                        except (ValueError, RecursionError) as error:
                            faults += 1
                            if show:
                                print(json.dumps({"fault": str(error), "text": command}))
                            continue
                        for key in ["%s %s" % (match["result"], match["kind"]) for match in found] or ["no-match"]:
                            results[key] = results.get(key, 0) + 1
                        for match in found if show else []:
                            refused = refusal(match, sub_agent, settings["maxFiles"]) is not None
                            print(json.dumps(dict(match, subAgent=sub_agent, refused=refused, text=command)))
    print(json.dumps({"commands": len(seen), "results": dict(sorted(results.items())), "faults": faults}))


def main():
    if sys.argv[1:2] == ["--count"] and len(sys.argv) > 2:
        return count(sys.argv[2:])
    try:
        hook()
    except Exception as error:  # A fault of the hook must never stop the work.
        note = "block-heavy: the hook did not check this command, so the command runs: %s: %s" % (type(error).__name__, error)
        print(json.dumps({"systemMessage": note, "hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": note}}))


if __name__ == "__main__":
    main()
