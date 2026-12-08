// Floating reactions. KEEP THIS LIST IDENTICAL to the `emoji in [...]` rule for
// parties/{id}/reactions in firestore.rules (single code points on purpose - no
// variation selectors - so the strings match exactly).
export const REACTIONS = ['💛', '🔥', '👏', '🎶', '😭', '🙌'];

// Quick picker for the chat box (any emoji is allowed in a message).
export const CHAT_EMOJIS = ['😀', '😂', '🥹', '😍', '🤩', '😎', '🥳', '😭', '😮‍💨', '🙏', '👍', '👏', '🙌', '🔥', '💛', '❤️‍🔥', '🎶', '🎧', '🎤', '🕺', '💃', '✨', '🌙', '☕'];
