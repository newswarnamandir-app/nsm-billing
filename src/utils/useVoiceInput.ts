import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

export type VoiceLang = 'en-IN' | 'bn-IN';

export function detectEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function useVoiceInput(
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void
) {
  const [listeningKey, setListeningKey] = useState<string | null>(null);
  const [voiceLang, setVoiceLang] = useState<VoiceLang>('en-IN');
  const [isEmbeddedIframe] = useState<boolean>(() => detectEmbeddedIframe());
  const [iframeMicBannerOpen, setIframeMicBannerOpen] = useState<boolean>(() =>
    detectEmbeddedIframe()
  );
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setListeningKey(null);
  }, []);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  const toggleVoiceInput = useCallback(
    (targetKey: string, onTranscript: (text: string) => void) => {
      if (listeningKey === targetKey) {
        stopListening();
        return;
      }

      if (recognitionRef.current) {
        stopListening();
      }

      if (isEmbeddedIframe) {
        setIframeMicBannerOpen(true);
        onNotify?.(
          'Voice typing requires a full browser tab. Click "Open Full Browser Tab for Voice Typing" above.',
          'info'
        );
        return;
      }

      const SpeechCtor =
        typeof window !== 'undefined'
          ? window.SpeechRecognition || window.webkitSpeechRecognition
          : undefined;

      if (!SpeechCtor) {
        onNotify?.(
          'Voice input is not supported in this browser. Please use Chrome or Edge, or type directly.',
          'error'
        );
        return;
      }

      try {
        const recognition = new SpeechCtor();
        recognition.lang = voiceLang;
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;
        recognition.continuous = false;

        recognition.onresult = (event) => {
          const raw = event.results?.[0]?.[0]?.transcript || '';
          const cleaned = raw.trim().replace(/[.।]+$/, '');
          if (cleaned) {
            onTranscript(cleaned);
            onNotify?.(`Voice captured: "${cleaned}"`, 'success');
          }
        };

        recognition.onerror = (event) => {
          if (
            event.error === 'not-allowed' ||
            event.error === 'service-not-allowed' ||
            event.error === 'audio-capture'
          ) {
            setIframeMicBannerOpen(true);
            onNotify?.(
              'Microphone access blocked. Open in a full browser tab or allow microphone permissions in site settings.',
              'error'
            );
          } else if (event.error === 'no-speech') {
            onNotify?.('No speech detected. Please tap the mic and speak clearly.', 'info');
          } else if (event.error !== 'aborted') {
            onNotify?.(`Voice input error (${event.error}). Please try again.`, 'error');
          }
          setListeningKey(null);
          recognitionRef.current = null;
        };

        recognition.onend = () => {
          setListeningKey(null);
          recognitionRef.current = null;
        };

        recognitionRef.current = recognition;
        setListeningKey(targetKey);
        recognition.start();
      } catch {
        setListeningKey(null);
        recognitionRef.current = null;
        setIframeMicBannerOpen(true);
        onNotify?.(
          'Microphone unavailable in preview frame. Open in a full browser tab for smooth voice typing.',
          'error'
        );
      }
    },
    [isEmbeddedIframe, listeningKey, onNotify, stopListening, voiceLang]
  );

  return {
    listeningKey,
    voiceLang,
    setVoiceLang,
    isEmbeddedIframe,
    iframeMicBannerOpen,
    dismissIframeMicBanner: () => setIframeMicBannerOpen(false),
    toggleVoiceInput,
    stopListening,
  };
}
