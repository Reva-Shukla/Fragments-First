import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Mic,
  Square,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  ShieldCheck,
  AlertCircle,
  FileAudio,
  Sparkles,
  Keyboard,
  CheckCircle2,
  Save,
  Send,
  Info,
} from 'lucide-react';
import { transcriptionApi } from '../../api/client';
import Spinner from './Spinner';

const DEFAULT_MAX_DURATION_SECONDS = 300; // 5 minutes
const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extensionForMime(mimeType) {
  const base = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a') return 'mp4';
  if (base === 'audio/ogg') return 'ogg';
  if (base === 'audio/wav' || base === 'audio/x-wav') return 'wav';
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'mp3';
  return 'webm';
}

function detectSupportedMimeType() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return '';
  }
  if (typeof window.MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  for (const candidate of PREFERRED_MIME_TYPES) {
    try {
      if (window.MediaRecorder.isTypeSupported(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore browser-specific isTypeSupported quirks
    }
  }
  return '';
}

function mapMediaError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone access was not granted. You can enable microphone permissions in your browser address bar and try again, or switch to Type Statement at any time.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was detected on this device. Please connect a microphone or switch to Type Statement.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your microphone appears to be in use by another application. Please close the other app and try again, or switch to Type Statement.';
  }
  if (name === 'SecurityError') {
    return 'Voice recording requires a secure browser context (HTTPS or localhost). You can continue using Type Statement.';
  }
  return 'Unable to start voice recording on this device. You can try again or switch to Type Statement.';
}

export default function VoiceStatementRecorder({
  onSubmitConfirmedTranscript,
  onSaveDraftTranscript,
  onSwitchToType,
  onDirtyChange,
  submitting = false,
  savingDraft = false,
  disabled = false,
}) {
  const isBrowserSupported =
    typeof window !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof window.MediaRecorder !== 'undefined';

  // Recording states: 'idle' | 'requesting' | 'recording' | 'paused' | 'recorded'
  const [recordState, setRecordState] = useState('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [supportsPause, setSupportsPause] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState(null);
  const [recordedMime, setRecordedMime] = useState('');
  const [audioUrl, setAudioUrl] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  // Backend transcription status & workflow
  const [transcriptionStatus, setTranscriptionStatus] = useState({
    loading: true,
    available: false,
    provider: 'none',
    maxDurationSeconds: DEFAULT_MAX_DURATION_SECONDS,
    maxFileSizeMb: 10,
    message: 'Checking transcription availability...',
  });
  const [transcriptionConsent, setTranscriptionConsent] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [hasTranscript, setHasTranscript] = useState(false);
  const [transcriptConfirmed, setTranscriptConfirmed] = useState(false);

  // Refs for cleanup & timer precision
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const elapsedRef = useRef(0);
  const audioUrlRef = useRef(null);
  const isMountedRef = useRef(true);

  const maxDurationSeconds = transcriptionStatus.maxDurationSeconds || DEFAULT_MAX_DURATION_SECONDS;

  // Query backend transcription capability on mount (authenticated)
  useEffect(() => {
    let active = true;
    transcriptionApi
      .status()
      .then(({ data }) => {
        if (!active) return;
        setTranscriptionStatus({
          loading: false,
          available: Boolean(data.available),
          provider: data.provider || 'none',
          maxDurationSeconds: data.max_duration_seconds || DEFAULT_MAX_DURATION_SECONDS,
          maxFileSizeMb: data.max_file_size_mb || 10,
          message: data.message || (data.available ? 'Speech-to-text available.' : 'Transcription not configured'),
        });
      })
      .catch(() => {
        if (!active) return;
        setTranscriptionStatus({
          loading: false,
          available: false,
          provider: 'none',
          maxDurationSeconds: DEFAULT_MAX_DURATION_SECONDS,
          maxFileSizeMb: 10,
          message: 'Transcription not configured',
        });
      });

    return () => {
      active = false;
    };
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopMediaTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      mediaStreamRef.current = null;
    }
  }, []);

  const revokeCurrentAudioUrl = useCallback(() => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setAudioUrl(null);
  }, []);

  // Notify parent when unsaved audio/recording exists and guard against accidental page unload
  const hasUnsavedWork =
    recordState === 'recording' ||
    recordState === 'paused' ||
    Boolean(recordedBlob) ||
    Boolean(transcript.trim());

  useEffect(() => {
    onDirtyChange?.(hasUnsavedWork);
  }, [hasUnsavedWork, onDirtyChange]);

  useEffect(() => {
    if (!hasUnsavedWork) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedWork]);

  // Strict cleanup on component unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopTimer();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.ondataavailable = null;
          recorder.onstop = null;
          recorder.onerror = null;
          recorder.stop();
        } catch {
          // Ignore cleanup errors
        }
      }
      mediaRecorderRef.current = null;
      stopMediaTracks();
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
  }, [stopMediaTracks, stopTimer]);

  const stopRecording = useCallback(
    (reasonNotice = '') => {
      stopTimer();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        if (reasonNotice) {
          setInfoMessage(reasonNotice);
        }
        try {
          recorder.stop();
        } catch {
          stopMediaTracks();
          setRecordState('idle');
        }
      } else {
        stopMediaTracks();
      }
    },
    [stopMediaTracks, stopTimer],
  );

  const startTimer = useCallback(() => {
    stopTimer();
    timerRef.current = setInterval(() => {
      elapsedRef.current += 1;
      const next = elapsedRef.current;
      if (isMountedRef.current) {
        setElapsedSeconds(next);
      }
      if (next >= maxDurationSeconds) {
        stopRecording(
          `Maximum recording duration (${formatDuration(maxDurationSeconds)}) reached. Your recording was saved locally for review.`,
        );
      }
    }, 1000);
  }, [maxDurationSeconds, stopRecording, stopTimer]);

  const handleStartRecording = async () => {
    if (!isBrowserSupported || disabled) return;

    setErrorMessage('');
    setInfoMessage('');
    setTranscript('');
    setHasTranscript(false);
    setTranscriptConfirmed(false);
    setTranscriptionConsent(false);
    revokeCurrentAudioUrl();
    setRecordedBlob(null);
    chunksRef.current = [];
    elapsedRef.current = 0;
    setElapsedSeconds(0);
    setRecordState('requesting');

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (isMountedRef.current) {
        setRecordState('idle');
        setErrorMessage(mapMediaError(err));
      }
      return;
    }

    if (!isMountedRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    mediaStreamRef.current = stream;

    const detectedMime = detectSupportedMimeType();
    let recorder;
    try {
      recorder = detectedMime
        ? new window.MediaRecorder(stream, { mimeType: detectedMime })
        : new window.MediaRecorder(stream);
    } catch {
      try {
        recorder = new window.MediaRecorder(stream);
      } catch {
        stopMediaTracks();
        setRecordState('idle');
        setErrorMessage(
          'Your browser could not initialize audio recording with a supported format. Please switch to Type Statement.',
        );
        return;
      }
    }

    mediaRecorderRef.current = recorder;
    setSupportsPause(typeof recorder.pause === 'function' && typeof recorder.resume === 'function');

    // Handle unexpected microphone disconnect / OS interruption calmly
    stream.getAudioTracks().forEach((track) => {
      track.onended = () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          stopRecording(
            'Your microphone connection was interrupted. Any audio recorded up to this point has been kept for playback.',
          );
        }
      };
    });

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onerror = () => {
      stopTimer();
      stopMediaTracks();
      if (isMountedRef.current) {
        setErrorMessage(
          'Recording was interrupted by a browser audio error. You can try recording again or switch to Type Statement.',
        );
        if (chunksRef.current.length === 0) {
          setRecordState('idle');
        }
      }
    };

    recorder.onstop = () => {
      stopTimer();
      stopMediaTracks();
      if (!isMountedRef.current) return;

      const finalMime = recorder.mimeType || detectedMime || 'audio/webm';
      const blob = new Blob(chunksRef.current, { type: finalMime });
      chunksRef.current = [];
      mediaRecorderRef.current = null;

      if (blob.size === 0) {
        setRecordState('idle');
        setErrorMessage('No audio was captured. Please check your microphone and try again.');
        return;
      }

      const objectUrl = URL.createObjectURL(blob);
      audioUrlRef.current = objectUrl;
      setRecordedBlob(blob);
      setRecordedMime(finalMime);
      setAudioUrl(objectUrl);
      setRecordState('recorded');
    };

    try {
      recorder.start(1000); // Emit chunks every second so interrupted sessions retain captured audio
      setRecordState('recording');
      startTimer();
    } catch {
      stopMediaTracks();
      mediaRecorderRef.current = null;
      setRecordState('idle');
      setErrorMessage('Could not start the audio recorder. Please try again or switch to Type Statement.');
    }
  };

  const handlePauseRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== 'recording' || typeof recorder.pause !== 'function') return;
    try {
      recorder.pause();
      stopTimer();
      setRecordState('paused');
    } catch {
      setErrorMessage('Pause is not supported in this browser session. You can stop recording at any time.');
    }
  };

  const handleResumeRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== 'paused' || typeof recorder.resume !== 'function') return;
    try {
      recorder.resume();
      setRecordState('recording');
      startTimer();
    } catch {
      setErrorMessage('Could not resume recording. Please stop and review what has been captured.');
    }
  };

  const handleDeleteRecording = () => {
    stopTimer();
    stopMediaTracks();
    revokeCurrentAudioUrl();
    setRecordedBlob(null);
    setRecordedMime('');
    setElapsedSeconds(0);
    elapsedRef.current = 0;
    setTranscript('');
    setHasTranscript(false);
    setTranscriptConfirmed(false);
    setTranscriptionConsent(false);
    setErrorMessage('');
    setInfoMessage('Temporary voice recording removed from memory.');
    setRecordState('idle');
  };

  const handleTranscribe = async () => {
    if (!recordedBlob || !transcriptionConsent || transcribing) return;

    const maxBytes = transcriptionStatus.maxFileSizeMb * 1024 * 1024;
    if (recordedBlob.size > maxBytes) {
      setErrorMessage(
        `This recording exceeds the ${transcriptionStatus.maxFileSizeMb} MB limit. Please record a shorter segment or type your statement manually.`,
      );
      return;
    }

    setTranscribing(true);
    setErrorMessage('');
    setInfoMessage('');

    try {
      const ext = extensionForMime(recordedMime || recordedBlob.type);
      const { data } = await transcriptionApi.transcribe(recordedBlob, {
        filename: `voice-statement.${ext}`,
        consentGranted: true,
        durationSeconds: elapsedSeconds,
      });
      setTranscript(data.transcript || '');
      setHasTranscript(true);
      setTranscriptConfirmed(false);
      setInfoMessage(
        'Transcript ready for your review. Please read carefully, correct any mistakes, and confirm before submitting.',
      );
    } catch (err) {
      const detail =
        err.response?.data?.detail ||
        'Transcription could not be completed. Your recording is still available for playback, and you can type your statement manually.';
      setErrorMessage(detail);
    } finally {
      setTranscribing(false);
    }
  };

  const handleConfirmAndSubmit = async () => {
    if (!transcript.trim() || !transcriptConfirmed) return;
    const ok = await onSubmitConfirmedTranscript?.(transcript.trim());
    if (ok) {
      // Release temporary local audio once submitted
      revokeCurrentAudioUrl();
      setRecordedBlob(null);
    }
  };

  const handleSaveDraft = async () => {
    if (!transcript.trim()) return;
    await onSaveDraftTranscript?.(transcript.trim());
  };

  const progressPct = Math.min(100, Math.round((elapsedSeconds / maxDurationSeconds) * 100));

  return (
    <div className="space-y-4" aria-label="Voice statement recording workspace">
      {/* Privacy & Local-Only Reassurance */}
      <div className="p-3.5 rounded-xl bg-[#F8F6F1] border border-[#D8D2C6]/80 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#C5A77B] shrink-0 mt-0.5" />
        <div className="text-xs text-[#5E7A91] leading-relaxed">
          <strong className="text-[#172D46] font-semibold">Private, on-device recording:</strong>{' '}
          Your microphone is only activated when you press Start Recording. Audio stays strictly in this browser tab&apos;s temporary memory, is never stored in <code className="text-[11px]">localStorage</code>, and is never uploaded without your explicit consent.
        </div>
      </div>

      {/* Unsupported Browser State */}
      {!isBrowserSupported && (
        <div className="notice notice-rose" role="alert">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-[#9B2C2C] shrink-0 mt-0.5" />
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#172D46]">
                Voice recording is not supported in this browser.
              </p>
              <p className="text-xs text-[#5E7A91] leading-relaxed">
                Your current browser does not provide microphone recording via MediaRecorder. You can safely type your account instead.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onSwitchToType}
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>Switch to Type Statement</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Calm Error Banner */}
      {errorMessage && (
        <div className="notice notice-rose" role="alert">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[#9B2C2C] shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed m-0">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Calm Info Banner */}
      {infoMessage && !errorMessage && (
        <div className="notice notice-cerulean" role="status" aria-live="polite">
          <div className="flex items-start gap-2">
            <Info className="w-4 h-4 text-[#294D6B] shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed m-0">{infoMessage}</p>
          </div>
        </div>
      )}

      {/* Main Recorder Card */}
      {isBrowserSupported && (
        <div className="p-5 rounded-2xl bg-[#FCFBF9] border border-[#D8D2C6] space-y-4">
          {/* Status Row & Elapsed Timer */}
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className={`w-2.5 h-2.5 rounded-full ${
                  recordState === 'recording'
                    ? 'bg-[#C5A77B] ring-4 ring-[#C5A77B]/25'
                    : recordState === 'paused'
                    ? 'bg-[#294D6B]'
                    : recordState === 'recorded'
                    ? 'bg-[#1E6B52]'
                    : 'bg-[#8FAFC4]'
                }`}
              />
              <span className="text-xs font-mono font-semibold uppercase tracking-wider text-[#172D46]">
                {recordState === 'requesting' && 'Requesting Microphone Permission...'}
                {recordState === 'recording' && 'Recording in Progress'}
                {recordState === 'paused' && 'Recording Paused'}
                {recordState === 'recorded' && 'Recording Ready for Playback'}
                {recordState === 'idle' && 'Ready to Record'}
              </span>
            </div>

            <div className="flex items-center gap-2 font-mono text-xs text-[#294D6B]">
              <span className="font-semibold text-[#172D46]" aria-live="off">
                {formatDuration(elapsedSeconds)}
              </span>
              <span className="text-[#8FAFC4]">/</span>
              <span className="text-[#5E7A91]">{formatDuration(maxDurationSeconds)} max</span>
            </div>
          </div>

          {/* Calm Progress Bar (Visible Duration Limit) */}
          <div
            className="w-full h-1.5 rounded-full bg-[#E8E4DC] overflow-hidden"
            role="progressbar"
            aria-label="Recording duration progress"
            aria-valuenow={elapsedSeconds}
            aria-valuemin={0}
            aria-valuemax={maxDurationSeconds}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${progressPct}%`,
                backgroundColor: progressPct >= 85 ? '#C5A77B' : '#294D6B',
              }}
            />
          </div>

          {/* Controls: Idle / Requesting */}
          {(recordState === 'idle' || recordState === 'requesting') && (
            <div className="flex items-center gap-3 flex-wrap pt-1">
              <button
                id="start-recording-btn"
                type="button"
                className="btn btn-primary"
                onClick={handleStartRecording}
                disabled={recordState === 'requesting' || disabled}
              >
                {recordState === 'requesting' ? <Spinner /> : <Mic className="w-4 h-4" />}
                <span>{recordState === 'requesting' ? 'Waiting for Permission...' : 'Start Recording'}</span>
              </button>
              <span className="text-xs text-[#5E7A91]">
                Speak at your own pace. Pause or stop whenever you need a moment.
              </span>
            </div>
          )}

          {/* Controls: Recording / Paused */}
          {(recordState === 'recording' || recordState === 'paused') && (
            <div className="flex items-center gap-3 flex-wrap pt-1">
              {supportsPause && recordState === 'recording' && (
                <button
                  id="pause-recording-btn"
                  type="button"
                  className="btn btn-ghost"
                  onClick={handlePauseRecording}
                >
                  <Pause className="w-4 h-4 text-[#294D6B]" />
                  <span>Pause</span>
                </button>
              )}

              {supportsPause && recordState === 'paused' && (
                <button
                  id="resume-recording-btn"
                  type="button"
                  className="btn btn-ghost"
                  onClick={handleResumeRecording}
                >
                  <Play className="w-4 h-4 text-[#294D6B]" />
                  <span>Resume</span>
                </button>
              )}

              <button
                id="stop-recording-btn"
                type="button"
                className="btn btn-primary"
                onClick={() => stopRecording('')}
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop Recording</span>
              </button>
            </div>
          )}

          {/* Playback & Actions: Recorded */}
          {recordState === 'recorded' && audioUrl && recordedBlob && (
            <div className="space-y-4 pt-1">
              <div className="p-3.5 rounded-xl bg-[#F8F6F1] border border-[#D8D2C6]/80 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-semibold text-[#172D46] flex items-center gap-1.5">
                    <FileAudio className="w-4 h-4 text-[#C5A77B]" />
                    <span>Your Local Recording</span>
                  </span>
                  <div className="flex items-center gap-2 text-[11px] font-mono text-[#5E7A91]">
                    <span>{formatDuration(elapsedSeconds)}</span>
                    <span>•</span>
                    <span>{formatFileSize(recordedBlob.size)}</span>
                  </div>
                </div>

                <audio
                  id="voice-playback-audio"
                  controls
                  src={audioUrl}
                  className="w-full"
                  aria-label="Play back your recorded voice statement"
                />
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  id="rerecord-btn"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleStartRecording}
                  disabled={transcribing || submitting}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Re-record</span>
                </button>

                <button
                  id="delete-recording-btn"
                  type="button"
                  className="btn btn-ghost btn-sm text-[#9B2C2C]"
                  onClick={handleDeleteRecording}
                  disabled={transcribing || submitting}
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#9B2C2C]" />
                  <span>Delete Recording</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Speech-to-Text Transcription Section (shown after a recording exists, or as subtle status info) */}
      {isBrowserSupported && recordState === 'recorded' && recordedBlob && (
        <div className="p-5 rounded-2xl bg-[#FCFBF9] border border-[#D8D2C6] space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#C5A77B]" />
              <h3 className="font-serif-clean text-base font-bold text-[#172D46] m-0">
                Speech-to-Text Transcription
              </h3>
            </div>
            {!transcriptionStatus.loading && (
              <span className={`badge ${transcriptionStatus.available ? 'badge-blue' : 'badge-amber'}`}>
                {transcriptionStatus.available ? 'Transcription Available' : 'Transcription Not Configured'}
              </span>
            )}
          </div>

          {transcriptionStatus.loading ? (
            <div className="flex items-center gap-2 text-xs text-[#5E7A91]">
              <Spinner />
              <span>Checking transcription availability...</span>
            </div>
          ) : !transcriptionStatus.available ? (
            <div className="space-y-3">
              <div className="notice notice-muted">
                <strong className="text-xs text-[#172D46] font-semibold block mb-1">
                  Transcription not configured
                </strong>
                <p className="text-xs text-[#5E7A91] leading-relaxed m-0">
                  Automatic speech-to-text is not currently configured on this server. Your recording remains available above so you can listen at your own pace and type your statement manually — no fabricated or placeholder transcript will ever be inserted.
                </p>
              </div>
              <button
                id="switch-to-type-btn"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onSwitchToType}
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>Type Statement Manually</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {!hasTranscript && (
                <>
                  <label
                    htmlFor="transcription-consent-checkbox"
                    className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#F8F6F1] border border-[#D8D2C6] cursor-pointer"
                  >
                    <input
                      id="transcription-consent-checkbox"
                      type="checkbox"
                      className="mt-0.5 accent-[#294D6B]"
                      checked={transcriptionConsent}
                      onChange={(e) => setTranscriptionConsent(e.target.checked)}
                    />
                    <span className="text-xs text-[#172D46] leading-relaxed">
                      I consent to sending this temporary audio recording to the configured speech-to-text service for transcription. The audio is processed transiently and will not be permanently stored.
                    </span>
                  </label>

                  <div className="flex items-center gap-3 flex-wrap">
                    <button
                      id="transcribe-recording-btn"
                      type="button"
                      className="btn btn-primary"
                      onClick={handleTranscribe}
                      disabled={!transcriptionConsent || transcribing || disabled}
                    >
                      {transcribing ? <Spinner /> : <Sparkles className="w-4 h-4" />}
                      <span>{transcribing ? 'Transcribing Recording...' : 'Transcribe Recording'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={onSwitchToType}
                      disabled={transcribing}
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      <span>Type Manually Instead</span>
                    </button>
                  </div>
                </>
              )}

              {/* Editable Transcript Review & Confirmation */}
              {hasTranscript && (
                <div className="space-y-3">
                  <div className="form-group">
                    <label htmlFor="voice-transcript-editor" className="form-label">
                      Review &amp; Edit Your Transcript
                    </label>
                    <textarea
                      id="voice-transcript-editor"
                      className="form-textarea"
                      rows={8}
                      value={transcript}
                      onChange={(e) => {
                        setTranscript(e.target.value);
                        setTranscriptConfirmed(false);
                      }}
                      style={{ minHeight: '170px', lineHeight: 1.7 }}
                      placeholder="Review and edit your transcript here..."
                    />
                    <span className="form-hint mt-1 block">
                      Correct any transcription mistakes above. Once confirmed and submitted, this text will be preserved verbatim as your original statement.
                    </span>
                  </div>

                  <label
                    htmlFor="transcript-confirm-checkbox"
                    className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FAF6EF] border border-[#C5A77B]/60 cursor-pointer"
                  >
                    <input
                      id="transcript-confirm-checkbox"
                      type="checkbox"
                      className="mt-0.5 accent-[#294D6B]"
                      checked={transcriptConfirmed}
                      onChange={(e) => setTranscriptConfirmed(e.target.checked)}
                    />
                    <span className="text-xs text-[#172D46] leading-relaxed">
                      <strong>Confirm Transcript:</strong> I have reviewed and edited this transcript and confirm it accurately reflects what I want to submit as my original statement.
                    </span>
                  </label>

                  <div className="flex items-center gap-3 flex-wrap pt-1">
                    <button
                      id="save-transcript-draft-btn"
                      type="button"
                      className="btn btn-ghost"
                      onClick={handleSaveDraft}
                      disabled={!transcript.trim() || savingDraft || submitting || disabled}
                    >
                      {savingDraft ? <Spinner /> : <Save className="w-4 h-4 text-[#8FAFC4]" />}
                      <span>Save Draft Privately</span>
                    </button>

                    <button
                      id="submit-confirmed-transcript-btn"
                      type="button"
                      className="btn btn-primary"
                      onClick={handleConfirmAndSubmit}
                      disabled={!transcript.trim() || !transcriptConfirmed || submitting || savingDraft || disabled}
                    >
                      {submitting ? <Spinner /> : <Send className="w-4 h-4 text-[#FCFBF9]" />}
                      <span>Submit Confirmed Transcript</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Subtle status footer while idle */}
      {isBrowserSupported && recordState === 'idle' && !transcriptionStatus.loading && !transcriptionStatus.available && (
        <p className="text-xs text-[#5E7A91] flex items-center gap-1.5 m-0">
          <CheckCircle2 className="w-3.5 h-3.5 text-[#C5A77B] shrink-0" />
          <span>
            Note: Automatic transcription is currently <strong>not configured</strong> on this server. You can still record and play back your voice privately, then type your account when ready.
          </span>
        </p>
      )}
    </div>
  );
}
