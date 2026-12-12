# Drive workspace

The [decision log](https://github.com/SovereignWebsite/AgileCell__Platform__Google/blob/cg-1-google-conductor/twin-log/twins/cg-1.google.conductor/log.md) records the independent Drive workflow and the request to publish progress in CG-20261212-14 and CG-20261212-15. This work lives on `cg-1-google-conductor/drive-workspace`. Check dev and this branch before each checkpoint.

Use the [G19](https://github.com/SovereignWebsite/AgileCell__Platform__Google/blob/dev/docs/briefs/G19-drive-memory-tokens.md) memory-only Drive API. Keep the existing Google Picker and drive.file permission boundary. A local sample should exercise browsing, navigation, search, sorting, folders, upload, preview, download and sign-out before a Google client is configured. Keep the production workflow separate from Health Check storage and Gmail.
