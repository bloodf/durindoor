# Headroom status fixture dependency contract

The credential-read fixture replaced the entire detect module and exported only
DEFAULT_HEADROOM_URL and getHeadroomStatus. Restoring the canonical
parsePortFromUrl import therefore made the status route catch Vitest's missing
export error and return its diagnostic response. That response has no url field,
so the unchanged credential assertion received undefined rather than a URL.

Reproduction with the canonical route and the old fixture: the specified two-file
run exited 1, with 1 failed and 14 passed tests. The failure was at
proxy-credential-reads.test.js:169: the given combination of arguments
(undefined and string) is invalid for this assertion.

The corrected fixture spreads an awaited actual detect import before its existing
default URL and getHeadroomStatus overrides. The pure parser stays real; the
status/network boundary stays mocked. All other mocks, credential strings,
user/operator branches and assertions remain byte-for-byte unchanged.
The route calls getManagedPid(parsePortFromUrl(url)), preserving requested-port
ownership, authentication, redaction and diagnostic behavior without a local clone.

Focused correction evidence is recorded below after execution. Runs use an empty
allowlisted environment and private HOME, DATA_DIR, temporary and cache directories,
a 295-second timeout and at most two workers. Existing parent dependency installs
are linked locally. No actual Headroom process, network, Python, system service,
listener or port 11434 operation is performed by these mocked tests.

Accepted source finding 620b1da783a3e7b96d400323e533c1ea49dcc502 motivated this
correction. Independent source re-review and the parent's native gate remain the
parent's responsibility. Broad coverage, build and browser checks are not rerun.

Correction result: exit 0; Test Files 2 passed (2); Tests 15 passed (15).
The credential file passed all 6 tests and ownership file passed all 9 tests.
A literal comparison against HEAD also passed: the entire credential test file
changes only the detect mock factory and added actual-import spread.
