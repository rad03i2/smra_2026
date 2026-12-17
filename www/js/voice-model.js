// تلميحات قصيرة للمحرك المحلي فقط. لا نضيف مبالغ أو هواتف إلى سياق التعرّف.
export function voiceHints(customers) {
  return (customers || []).slice(0, 5).map((c) =>
    String(c.name || '').replace(/[^ء-غف-يگچپژ ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28)
  ).filter(Boolean).join('، ');
}

export function cleanTranscript(text) {
  return String(text || '').replace(/[\u064b-\u065f\u0670]/g, '').replace(/\s+/g, ' ')
    .replace(/[،,.!?؟\s]+$/, '').trim();
}
