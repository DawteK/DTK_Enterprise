"use strict";

const WebSocket = require("ws");

const DEFAULT_MODEL = "gpt-realtime-2.1-mini";
const SAMPLE_RATE = 24000;
const CHANNELS = 1;
const BITS_PER_SAMPLE = 16;

function pcm16ToWav(pcm) {
  if (!Buffer.isBuffer(pcm) || pcm.length === 0 || pcm.length % 2 !== 0) {
    throw new Error("Audio Realtime vide ou PCM16 incomplet.");
  }
  const header = Buffer.alloc(44);
  const byteRate = SAMPLE_RATE * CHANNELS * BITS_PER_SAMPLE / 8;
  const blockAlign = CHANNELS * BITS_PER_SAMPLE / 8;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(CHANNELS, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(BITS_PER_SAMPLE, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function realtimeUsageCost(usage, env) {
  if (!usage || typeof usage !== "object") return null;
  const config = env || process.env;
  const rate = (name, fallback) => {
    const value = Number(config[name]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  const input = usage.input_token_details || {};
  const output = usage.output_token_details || {};
  const cached = input.cached_tokens_details || {};
  const inputText = Number.isFinite(input.text_tokens) ? input.text_tokens : Number(usage.input_tokens) || 0;
  const inputAudio = Number(input.audio_tokens) || 0;
  const cachedText = Math.min(inputText, Number(cached.text_tokens) || 0);
  const cachedAudio = Math.min(inputAudio, Number(cached.audio_tokens) || 0);
  const outputText = Number.isFinite(output.text_tokens) ? output.text_tokens : 0;
  const outputAudio = Number.isFinite(output.audio_tokens) ? output.audio_tokens : Number(usage.output_tokens) || 0;
  return (
    ((inputText - cachedText) * rate("TTS_REALTIME_INPUT_TEXT_PRICE_PER_1M", 0.60)) +
    (cachedText * rate("TTS_REALTIME_CACHED_TEXT_PRICE_PER_1M", 0.06)) +
    ((inputAudio - cachedAudio) * rate("TTS_REALTIME_INPUT_AUDIO_PRICE_PER_1M", 10.00)) +
    (cachedAudio * rate("TTS_REALTIME_CACHED_AUDIO_PRICE_PER_1M", 0.30)) +
    (outputText * rate("TTS_REALTIME_OUTPUT_TEXT_PRICE_PER_1M", 2.40)) +
    (outputAudio * rate("TTS_REALTIME_OUTPUT_AUDIO_PRICE_PER_1M", 20.00))
  ) / 1e6;
}

function generateRealtimeSpeech(options) {
  const opts = options || {};
  const apiKey = String(opts.apiKey || "").trim();
  const text = String(opts.text || "").trim();
  const voice = String(opts.voice || "shimmer");
  const model = String(opts.model || DEFAULT_MODEL);
  const instructions = String(opts.instructions || "Speak naturally in French.");
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : 45000;
  const WebSocketImpl = opts.WebSocketImpl || WebSocket;

  if (!apiKey) return Promise.reject(new Error("OPENAI_API_KEY absente."));
  if (!text) return Promise.reject(new Error("Texte TTS vide."));

  return new Promise((resolve, reject) => {
    const url = "wss://api.openai.com/v1/realtime?model=" + encodeURIComponent(model);
    const ws = new WebSocketImpl(url, {
      headers: { Authorization: "Bearer " + apiKey }
    });
    const chunks = [];
    let configured = false;
    let settled = false;

    const timer = setTimeout(() => finish(new Error("Délai Realtime TTS dépassé.")), timeoutMs);
    if (timer.unref) timer.unref();

    function finish(error, result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch (_) {}
      if (error) reject(error);
      else resolve(result);
    }

    ws.on("error", error => finish(new Error("Connexion Realtime TTS : " + (error.message || "erreur WebSocket"))));
    ws.on("close", () => {
      if (!settled) finish(new Error("Connexion Realtime TTS fermée avant la fin de la réponse."));
    });
    ws.on("message", raw => {
      let event;
      try { event = JSON.parse(raw.toString()); }
      catch (_) { return finish(new Error("Événement JSON invalide reçu de Realtime TTS.")); }

      if (event.type === "error") {
        return finish(new Error(event.error && event.error.message || "Erreur de l'API Realtime TTS."));
      }

      if (event.type === "session.created" && !configured) {
        configured = true;
        ws.send(JSON.stringify({
          type: "session.update",
          session: {
            type: "realtime",
            model,
            output_modalities: ["audio"],
            instructions,
            audio: {
              output: {
                format: { type: "audio/pcm", rate: SAMPLE_RATE },
                voice
              }
            }
          }
        }));
        return;
      }

      if (event.type === "session.updated") {
        ws.send(JSON.stringify({
          type: "conversation.item.create",
          item: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text }]
          }
        }));
        ws.send(JSON.stringify({ type: "response.create", response: { output_modalities: ["audio"] } }));
        return;
      }

      if (event.type === "response.output_audio.delta") {
        try { chunks.push(Buffer.from(event.delta, "base64")); }
        catch (_) { finish(new Error("Bloc audio Base64 invalide reçu de Realtime TTS.")); }
        return;
      }

      if (event.type === "response.done") {
        if (!event.response || event.response.status !== "completed") {
          return finish(new Error("La génération vocale Realtime ne s'est pas terminée correctement."));
        }
        try {
          const pcm = Buffer.concat(chunks);
          return finish(null, { audio: pcm16ToWav(pcm), usage: event.response.usage || null });
        } catch (error) {
          return finish(error);
        }
      }
    });
  });
}

module.exports = { generateRealtimeSpeech, pcm16ToWav, realtimeUsageCost, DEFAULT_MODEL, SAMPLE_RATE };
