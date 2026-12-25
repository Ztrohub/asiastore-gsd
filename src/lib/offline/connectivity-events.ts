// Dispatched on window when the server becomes reachable again after being unreachable.
// Sync loops listen for it and retry pending rows right away instead of waiting out backoff.
export const CONNECTIVITY_RESTORED_EVENT = "asiatek:connectivity-restored";
