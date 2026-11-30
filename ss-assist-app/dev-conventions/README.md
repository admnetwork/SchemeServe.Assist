# Scheme conventions for local builds

Each file `<schemeId>.json` holds the scheme conventions of one scheme (Task 9u). A convention prefills a decision when the submission gives no answer. The person must accept it before Assist sends it.

The files hold scheme configuration only: a question name, a value, a condition, and a basis. They hold no case or client data. A basis names no product.

## Status

The files are candidates for upload to the data lookup `AssistConventions <schemeId>` of each scheme. After the upload, the scheme lookup source reads the rows on the environments where Nic switches it on.

## How the rows were made

1. Read the final answers of recent cases of the scheme.
2. Keep a question when most cases agree on one value. The basis gives the count, for example "(21 of 22 recent cases)".
3. Leave out a value that is equal to the default of the scheme. The default already gives it.

At run time Assist checks each row against the question set. A value that is not an option of the question is not used. The source row counts it.

## Turn them on

A build reads the files only when the build-time flag `VITE_ASSIST_LOCAL_CONVENTIONS` is `1`, for example in a git-ignored `.env.local`. A build without the flag has no row in its bundle.
