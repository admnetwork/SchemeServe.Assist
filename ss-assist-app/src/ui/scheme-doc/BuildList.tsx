import { useState } from "react";
import { BUILD_TEXT, buildListFileName, buildListMarkdown, type BuildVersion } from "../../domain/scheme-doc/build-layout";
import { downloadFile } from "../../jobs/download";

// The buttons that keep the list of what the build cannot take (slice 13 Task 35). The specification does not have the list.
export function BuildList({ build }: { build: BuildVersion }) {
  const [status, setStatus] = useState("");
  const copy = async () => {
    try {
      // navigator.clipboard is undefined on an insecure connection, and the call then throws.
      await navigator.clipboard.writeText(buildListMarkdown(build));
      setStatus(BUILD_TEXT.copied);
    } catch {
      setStatus(BUILD_TEXT.refused);
    }
  };
  const download = () => {
    const name = buildListFileName(build);
    downloadFile(name, new TextEncoder().encode(buildListMarkdown(build)), "text/markdown");
    setStatus(BUILD_TEXT.downloaded(name));
  };
  return (
    <>
      <p>{BUILD_TEXT.listNote}</p>
      <div className="export-row">
        <button type="button" className="small-button" onClick={() => void copy()}>
          {BUILD_TEXT.copy}
        </button>
        <button type="button" className="small-button" onClick={download}>
          {BUILD_TEXT.download}
        </button>
      </div>
      <p role="status" className="compare__note">
        {status}
      </p>
    </>
  );
}
