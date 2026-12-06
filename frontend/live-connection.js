export function createLiveConnection({ onStateChange, onMessage, timeout = 10000 }) {
  let source = null;
  let timer = null;

  function clearDeadline() {
    clearTimeout(timer);
    timer = null;
  }

  function disconnect() {
    clearDeadline();
    const previous = source;
    source = null;
    previous?.close();
  }

  function unavailable() {
    disconnect();
    onStateChange("unavailable");
  }

  function startDeadline() {
    if (timer === null) timer = setTimeout(unavailable, timeout);
  }

  function connect() {
    disconnect();
    onStateChange("connecting");
    try {
      source = new EventSource("/events");
    } catch {
      unavailable();
      return;
    }
    const attempt = source;
    startDeadline();
    attempt.onopen = () => {
      if (source !== attempt) return;
      clearDeadline();
      onStateChange("connected");
    };
    attempt.onerror = () => {
      if (source !== attempt) return;
      if (attempt.readyState === EventSource.CLOSED) {
        unavailable();
      } else {
        startDeadline();
        onStateChange("reconnecting");
      }
    };
    attempt.onmessage = (event) => {
      if (source === attempt) onMessage(event);
    };
  }

  return { connect, disconnect };
}
