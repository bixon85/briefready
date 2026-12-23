# Voice verification

- Implementation: Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) in
  `frontend/components/VoiceChat.tsx`, with interim transcript, start/stop and error handling.
- Automated browser tests of speech recognition: NOT TESTED (no simulated recognition harness).
- Real microphone test: BLOCKED (no physical microphone test was possible in this environment).
- The voice transcript feeds the same request creation and analysis workflow as typed text.

Honest statement: voice input is implemented but was not verified with real speech. No speech
model was installed; none is required by the project.
