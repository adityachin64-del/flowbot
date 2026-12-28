// ============================================================
// Reading a phone call's outcome off the handset, without a provider.
//
// No browser exposes telephony state — there is no API that says whether a call
// connected. What a page can see is itself: tap a tel: link and the dialler takes
// the foreground, so the page goes hidden; come back and it goes visible again.
// The gap between those two moments is how long the handset held the call.
//
// That length is the signal. A call nobody takes is short — the agent gives up, or
// it is rejected outright. A conversation is long. Between the two sits a band
// where a full ring-out and a very brief "wrong number" look the same, and in that
// band the honest answer is to ask rather than guess.
//
// It is a measurement of time, not a reading of the call. Plivo's callback is the
// only thing that knows for certain; this is what the free path can honestly do.
// ============================================================

export const DEFAULT_BANDS = { noAnswerUnderSeconds: 20, answeredOverSeconds: 45 };

/**
 * @param {number} awaySeconds   how long the page was hidden
 * @param {number} noAnswerUnderSeconds  shorter than this and nobody took the call
 * @param {number} answeredOverSeconds   longer than this and somebody did
 * @returns {{outcome: "answered"|"no_answer"|null, reason: string}}
 *          outcome null means the length did not settle it — ask the agent.
 */
export function readOutcome({ awaySeconds, noAnswerUnderSeconds, answeredOverSeconds } = {}) {
  // Number(null) is 0, and 0 seconds would read as "nobody picked up" — which would
  // fire a WhatsApp at someone who may well have talked. A missing measurement has
  // to stay missing, so only an actual number counts.
  const away = typeof awaySeconds === "number" ? awaySeconds
    : (typeof awaySeconds === "string" && awaySeconds.trim() !== "" ? Number(awaySeconds) : NaN);
  if (!Number.isFinite(away) || away < 0) {
    return { outcome: null, reason: "The call was not timed." };
  }
  const low = Math.max(1, Number(noAnswerUnderSeconds) || DEFAULT_BANDS.noAnswerUnderSeconds);
  // A crossed pair would make every call ambiguous, so the upper band always wins.
  const high = Math.max(low + 1, Number(answeredOverSeconds) || DEFAULT_BANDS.answeredOverSeconds);

  if (away < low) {
    return { outcome: "no_answer", reason: `The call lasted ${Math.round(away)}s — too short to have been picked up.` };
  }
  if (away >= high) {
    return { outcome: "answered", reason: `The call lasted ${Math.round(away)}s, so it was picked up.` };
  }
  return { outcome: null, reason: `The call lasted ${Math.round(away)}s, which could go either way.` };
}

/**
 * Watch for the dialler taking over and handing back.
 *
 * Only a hide that happens right after the dial counts. Without that guard, an
 * agent who switched to another app ten minutes later would have that trip read
 * back as the call.
 *
 * @returns {() => void} stop watching
 */
export function watchHandset({ armWithinMs = 10000, onLeave, onReturn, now = () => Date.now() }) {
  const armedAt = now();
  let leftAt = null;
  let finished = false;

  const hidden = () => {
    if (finished || leftAt !== null) return;
    if (now() - armedAt > armWithinMs) return;   // too late to be this call
    leftAt = now();
    // A phone short of memory may discard this tab during a long call, so the moment
    // it goes away is written down before that can happen.
    if (onLeave) onLeave({ leftAt });
  };
  const shown = () => {
    if (finished || leftAt === null) return;
    finished = true;
    const awaySeconds = (now() - leftAt) / 1000;
    stop();
    onReturn({ awaySeconds });
  };
  const onVisibility = () => (document.visibilityState === "hidden" ? hidden() : shown());

  function stop() {
    finished = true;
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", hidden);
    window.removeEventListener("blur", hidden);
    window.removeEventListener("focus", shown);
  }

  document.addEventListener("visibilitychange", onVisibility);
  // Safari backgrounds a tab for a tel: link without always firing visibilitychange.
  window.addEventListener("pagehide", hidden);
  window.addEventListener("blur", hidden);
  window.addEventListener("focus", shown);
  return stop;
}
