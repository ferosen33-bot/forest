// Sprachausgabe über ElevenLabs (optional). Ohne Schlüssel spricht das Overlay mit der Browser-Stimme.
import { config } from "./config.js";

export const ttsEnabled = () => !!(config.elevenlabs.apiKey && config.elevenlabs.voiceId);

/** Erzeugt MP3-Audio für einen Text. Gibt einen Buffer zurück oder wirft einen Fehler. */
export async function synthesize(text) {
  const { apiKey, voiceId, model } = config.elevenlabs;
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({
        text,
        model_id: model,
        voice_settings: { stability: 0.4, similarity_boost: 0.8, style: 0.35 },
      }),
    }
  );
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`ElevenLabs HTTP ${res.status} ${msg.slice(0, 200)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}
