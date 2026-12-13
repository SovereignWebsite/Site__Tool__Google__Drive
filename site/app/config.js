// Public values only. A Google OAuth client ID and a browser API key are public by design (they are in every
// page that uses them); the client is limited by the origins listed in Google Cloud, and the key by its referrers.
// Never put a client secret here: the token flow in the browser has none. Dinis owns these values (see /app/setup/).
window.DRIVE_CONFIG = {
  clientId: "156007469166-mu8j47mcqgm8159ajni4s2uchocf9v97.apps.googleusercontent.com", // sovereign-apps project (owner agent@riskmandate.ai), External, Testing
  apiKey: "",            // Browser API key, restricted to this site and the Picker API
  appId: "",             // Google Cloud project number (the Picker needs it to grant drive.file access)
  // Whole Drive, read only: names, folders, owners and sharing; no contents, no changes (Dinis, CD-20261212-1).
  // drive.file is the other allowed value (files picked or created only).
  scope: "https://www.googleapis.com/auth/drive.metadata.readonly"
};
