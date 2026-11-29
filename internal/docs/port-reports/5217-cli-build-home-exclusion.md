# 5217 CLI build HOME exclusion

Source: [9router #5217](https://github.com/decolua/9router/pull/5217), base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head `4b20f4083d1a66c338859538844f61fc15698497`. Its CLI change excludes `.build-home` from recursive copies, removes its path segments from NFT trace file lists, and rejects a staged build HOME before packaging. Its trace scrubber skips malformed traces; this port fails closed on malformed trace JSON or file lists.

DurinDoor sets HOME, USERPROFILE, APPDATA and LOCALAPPDATA to `cli/.build-home` for the Next build with workspace tracing, then stages standalone output, dependencies, static files and sidecars into the resolved CLI app directory. Before this change, a disposable synthetic standalone fixture copied `nested/.build-home/jwt-secret` and retained `nested/.build-home/jwt-secret` in `trace.nft.json`. The fixture contained only synthetic text.

The copy now excludes the exact `.build-home` segment. The final staging pass removes POSIX and Windows trace references and rejects leftover build HOME directories or invalid traces. The unit fixture covers nested synthetic `jwt-secret`, `machine-id`, `data.sqlite` and `data.sqlite-wal`, preserves ordinary `home` and `.build-home-other` paths and unrelated trace metadata, and rejects a deliberately reintroduced artifact. It does not read secret contents or run packaging.

The source also changes CodeBuddyIntl headers and channel error handling. Those hunks remain in the separate #5132 qualification and are not included here.
