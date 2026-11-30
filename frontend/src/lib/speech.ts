// Audio con la voz del navegador (RF-06/CA-06, RF-11).
// Gratis, sin servicio de voz de paga y sin cuenta extra. Si el navegador
// no tiene síntesis de voz, `speak` devuelve false y la app sigue
// funcionando sin audio (el audio es un apoyo, no un bloqueo).

/** Reproduce un texto con la voz del navegador. Devuelve false si no se pudo. */
export function speak(text: string, lang: 'en-US' | 'es-MX' = 'en-US'): boolean {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    const prefix = lang.slice(0, 2);
    const voice = synth
      .getVoices()
      .find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (voice) utterance.voice = voice;
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/** Detiene cualquier audio en curso. */
export function stopSpeaking(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Sin voz, no hay nada que detener.
  }
}
