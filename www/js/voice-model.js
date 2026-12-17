export function cleanTranscript(text) {
  return String(text || '').replace(/[\u064b-\u065f\u0670]/g, '').replace(/\s+/g, ' ')
    .replace(/[،,.!?؟\s]+$/, '').trim();
}
