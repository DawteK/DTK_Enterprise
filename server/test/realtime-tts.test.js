"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const EventEmitter = require("node:events");
const { generateRealtimeSpeech, pcm16ToWav, realtimeUsageCost, SAMPLE_RATE } = require("../realtime-tts");

class FakeWebSocket extends EventEmitter {
  static instances = [];
  constructor(url, options) {
    super();
    this.url = url;
    this.options = options;
    this.sent = [];
    FakeWebSocket.instances.push(this);
  }
  send(value) { this.sent.push(JSON.parse(value)); }
  close() {}
  event(value) { this.emit("message", Buffer.from(JSON.stringify(value))); }
}

test("Realtime speech uses requested voice, sends text, and returns a valid PCM WAV", async () => {
  FakeWebSocket.instances = [];
  const pending = generateRealtimeSpeech({
    apiKey: "test-key",
    text: "Bonjour, monsieur le directeur.",
    voice: "shimmer",
    model: "gpt-realtime-2.1-mini",
    instructions: "Voix féminine française, naturelle et professionnelle.",
    WebSocketImpl: FakeWebSocket,
    timeoutMs: 1000
  });
  const ws = FakeWebSocket.instances[0];
  assert.match(ws.url, /model=gpt-realtime-2\.1-mini/);
  assert.equal(ws.options.headers.Authorization, "Bearer test-key");
  ws.event({ type: "session.created" });
  assert.equal(ws.sent[0].type, "session.update");
  assert.equal(ws.sent[0].session.audio.output.voice, "shimmer");
  assert.deepEqual(ws.sent[0].session.output_modalities, ["audio"]);
  ws.event({ type: "session.updated" });
  assert.equal(ws.sent[1].type, "conversation.item.create");
  assert.equal(ws.sent[1].item.content[0].text, "Bonjour, monsieur le directeur.");
  assert.equal(ws.sent[2].type, "response.create");
  const pcm = Buffer.from([0, 0, 1, 0, 255, 127, 0, 128]);
  ws.event({ type: "response.output_audio.delta", delta: pcm.toString("base64") });
  ws.event({ type: "response.done", response: {
    status: "completed",
    usage: {
      input_tokens: 10, output_tokens: 100,
      input_token_details: { text_tokens: 10, audio_tokens: 0, cached_tokens: 0, cached_tokens_details: { text_tokens: 0, audio_tokens: 0 } },
      output_token_details: { text_tokens: 0, audio_tokens: 100 }
    }
  } });
  const generated = await pending;
  const wav = generated.audio;
  assert.ok(Math.abs(realtimeUsageCost(generated.usage) - 0.002006) < 1e-12);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.readUInt32LE(24), SAMPLE_RATE);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.deepEqual(wav.subarray(44), pcm);
});

test("Realtime speech rejects API errors and incomplete audio", async () => {
  FakeWebSocket.instances = [];
  const failed = generateRealtimeSpeech({
    apiKey: "test-key", text: "Bonjour", WebSocketImpl: FakeWebSocket, timeoutMs: 1000
  });
  FakeWebSocket.instances[0].event({ type: "error", error: { message: "invalid voice" } });
  await assert.rejects(failed, /invalid voice/);

  FakeWebSocket.instances = [];
  const empty = generateRealtimeSpeech({
    apiKey: "test-key", text: "Bonjour", WebSocketImpl: FakeWebSocket, timeoutMs: 1000
  });
  const ws = FakeWebSocket.instances[0];
  ws.event({ type: "session.created" });
  ws.event({ type: "session.updated" });
  ws.event({ type: "response.done", response: { status: "completed" } });
  await assert.rejects(empty, /vide|incomplet/i);
});

test("PCM WAV conversion rejects empty or odd-length audio", () => {
  assert.throws(() => pcm16ToWav(Buffer.alloc(0)), /vide/i);
  assert.throws(() => pcm16ToWav(Buffer.from([0])), /incomplet/i);
});


test("Realtime TTS billing separates cached text and generated audio token rates", () => {
  const cost = realtimeUsageCost({
    input_tokens: 100, output_tokens: 50,
    input_token_details: {
      text_tokens: 100, audio_tokens: 0, cached_tokens: 40,
      cached_tokens_details: { text_tokens: 40, audio_tokens: 0 }
    },
    output_token_details: { text_tokens: 10, audio_tokens: 40 }
  });
  const expected = ((60 * 0.60) + (40 * 0.06) + (10 * 2.40) + (40 * 20.00)) / 1e6;
  assert.ok(Math.abs(cost - expected) < 1e-12);
  assert.equal(realtimeUsageCost(null), null);
});
