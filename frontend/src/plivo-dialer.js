// ============================================================
// Browser calling over Plivo's WebRTC SDK.
//
// The SDK is a large library that only matters to owners who have switched browser
// calling on, so it is imported on first use and Vite keeps it in its own chunk —
// everybody else never downloads it.
//
// Nothing here knows about Plivo credentials. It asks the server for a short-lived
// access token and logs in with that.
// ============================================================

let sdkPromise = null;

// The package has shipped the constructor under a few names across versions.
const loadSdk = () => (sdkPromise ||= import("plivo-browser-sdk").then((module) => {
  const Plivo = module?.Plivo || module?.default?.Plivo || module?.default;
  if (typeof Plivo !== "function") throw new Error("The Plivo browser SDK did not load.");
  return Plivo;
}));

const FAILURE_HINTS = [
  [/permission|notallowed|microphone/i, "Allow microphone access in your browser — a browser call cannot be placed without it."],
  [/not ?supported|webrtc/i, "This browser cannot place WebRTC calls. Use Chrome, Edge or Firefox."],
  [/token|unauthor|forbidden|401|403/i, "Plivo rejected the login. Check the Auth ID, Auth Token and endpoint username in Follow-up settings."],
];
const readableFailure = (detail) => {
  const text = String(detail || "");
  return (FAILURE_HINTS.find(([pattern]) => pattern.test(text)) || [, ""])[1] || text || "The call could not be placed.";
};

/**
 * One softphone for the page.
 *
 * @param {() => Promise<{token:string}>} getToken asks the server to mint an access token
 * @param {(state: {phase:string, detail?:string}) => void} onState
 *        phase is one of: connecting | ready | ringing | answered | ended | failed
 */
export function createPlivoDialer({ getToken, onState }) {
  let client = null;
  let loginPromise = null;
  let destroyed = false;

  const emit = (phase, detail) => { if (!destroyed) onState({ phase, detail }); };

  async function login() {
    if (destroyed) throw new Error("The dialler was closed.");
    if (client && client.client.isLoggedIn) return client;
    if (loginPromise) return loginPromise;

    loginPromise = (async () => {
      emit("connecting");
      const Plivo = await loadSdk();
      const { token } = await getToken();
      if (!token) throw new Error("No Plivo access token was issued.");

      const instance = new Plivo({
        debug: "ERROR",
        permOnClick: true,        // ask for the microphone when a call starts, not on page load
        enableTracking: true,
        codecs: ["OPUS", "PCMU"],
        enableIPV6: false,
      });
      const sdk = instance.client;

      // Call progress. "ringing" is the lead's phone actually ringing, which is the
      // moment worth showing; everything before it is signalling.
      sdk.on("onCalling", () => emit("ringing"));
      sdk.on("onCallRemoteRinging", () => emit("ringing"));
      sdk.on("onCallAnswered", () => emit("answered"));
      sdk.on("onCallTerminated", () => emit("ended"));
      sdk.on("onCallFailed", (cause) => emit("failed", readableFailure(cause)));
      sdk.on("onWebrtcNotSupported", () => emit("failed", readableFailure("not supported")));
      sdk.on("onMediaPermission", (event) => {
        if (event && event.status === "failure") emit("failed", readableFailure("permission"));
      });

      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Plivo login timed out.")), 20000);
        sdk.on("onLogin", () => { clearTimeout(timer); resolve(); });
        sdk.on("onLoginFailed", (cause) => { clearTimeout(timer); reject(new Error(readableFailure(cause))); });
        sdk.loginWithAccessToken(token);
      });

      client = instance;
      emit("ready");
      return instance;
    })().catch((error) => {
      loginPromise = null;
      emit("failed", readableFailure(error.message || error));
      throw error;
    });

    return loginPromise;
  }

  return {
    /** Log in ahead of time so the first call does not wait on it. */
    warmUp: () => login().catch(() => {}),

    /**
     * Place a call. extraHeaders keys must start with X-PH-; Plivo forwards them to
     * the Answer URL, which is how the server knows which attempt this is.
     */
    async call(number, extraHeaders) {
      const instance = await login();
      instance.client.call(String(number).replace(/\D/g, ""), extraHeaders || {});
    },

    hangup() {
      try { client?.client?.hangup(); } catch { /* already down */ }
    },

    destroy() {
      destroyed = true;
      try { client?.client?.logout(); } catch { /* nothing to log out of */ }
      client = null;
      loginPromise = null;
    },
  };
}
