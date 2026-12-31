// Dispatched on window when the server becomes reachable again after being unreachable.
// Sync loops listen for it and retry pending rows right away instead of waiting out backoff.
export const CONNECTIVITY_RESTORED_EVENT = "asiatek:connectivity-restored";

// Dispatched on window when new queue rows should be sent without waiting for the next tick.
export const QUEUE_CHANGED_EVENT = "asiatek:queue-changed";

// Call it after the local save. It only wakes the sync loops, so nothing waits for the server.
export function notifyQueueChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(QUEUE_CHANGED_EVENT));
}
