import { useEffect, useRef, useState } from 'react';
import { Loader2, Music4, Play, Square, Upload, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { MAX_AUDIO_BYTES, pendingBlobName, pendingToFile, uploadAdminFile } from '@/lib/blobUpload';
import { cn } from '@/lib/utils';

// Extension -> MIME type sent to Blob. The browser's own `file.type` is not used: it differs per
// OS (an .m4a can arrive as audio/x-m4a, video/mp4 or empty). All of these are in the allowed list
// of api/blob-upload.js.
const AUDIO_TYPES = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
};
const EXTENSIONS = Object.keys(AUDIO_TYPES);
const ACCEPT = `${EXTENSIONS.map((e) => `.${e}`).join(',')},audio/*`;

const extensionOf = (name) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';

const formatSize = (bytes) =>
  bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

function describeLink(url) {
  try {
    const parsed = new URL(url);
    return { file: decodeURIComponent(parsed.pathname.split('/').pop()) || url, host: parsed.host };
  } catch {
    return { file: url, host: '' };
  }
}

const carriesFiles = (e) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

/** A "listen" button that only creates the <audio> element - and so only downloads anything -
 * once it is pressed. Give it `key={src}` so a new source starts closed again. */
function LazyPreview({ src }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} className="shrink-0 gap-1.5">
        <Play className="size-3.5" /> Nghe thử
      </Button>
    );
  }
  return (
    <div className="flex w-full items-center gap-2">
      <audio src={src} controls autoPlay preload="none" className="h-8 min-w-0 flex-1" />
      <Button type="button" variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close preview" className="shrink-0">
        <Square className="size-3.5" />
      </Button>
    </div>
  );
}

/**
 * The song's audio: paste a link, or drop / pick a file. A picked file is only STAGED - checked,
 * renamed and optionally listened to locally. With `pending` + `onPendingChange` the FORM owns that
 * file and uploads it when it is saved (nothing reaches Blob before that); without them it goes to
 * Vercel Blob when "Upload" is pressed.
 * A linked file is never loaded until "Nghe thử" is pressed, so editing a song costs no Blob data
 * transfer. `onChange` receives the URL to store in `audioSrc`, as before.
 */
export default function AudioUploadField({ label, value, onChange, folder, pending, onPendingChange, disabled }) {
  const inputRef = useRef(null);
  const deferred = Boolean(onPendingChange);
  const [localStaged, setLocalStaged] = useState(null);
  const staged = deferred ? pending : localStaged; // { file, ext, type, name, localUrl }
  const setStaged = deferred ? onPendingChange : setLocalStaged;
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  // The local preview URL lives exactly as long as the staged file.
  const localUrl = staged?.localUrl;
  useEffect(() => {
    if (!localUrl) return undefined;
    return () => URL.revokeObjectURL(localUrl);
  }, [localUrl]);

  // A file dropped just outside the zone would make the browser leave the form to open it.
  useEffect(() => {
    const guard = (e) => {
      if (carriesFiles(e)) e.preventDefault();
    };
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    return () => {
      window.removeEventListener('dragover', guard);
      window.removeEventListener('drop', guard);
    };
  }, []);

  function stage(file) {
    if (inputRef.current) inputRef.current.value = ''; // the same file can be picked again
    if (!file || uploading || disabled) return;
    const ext = extensionOf(file.name);
    if (!AUDIO_TYPES[ext]) {
      setError(`Please choose an audio file (${EXTENSIONS.join(', ')}).`);
      return;
    }
    if (file.size === 0) {
      setError('That file is empty.');
      return;
    }
    if (file.size > MAX_AUDIO_BYTES) {
      setError(`That file is ${formatSize(file.size)} - the limit is ${MAX_AUDIO_BYTES / 1048576} MB.`);
      return;
    }
    setError('');
    setStaged({ file, ext, type: AUDIO_TYPES[ext], name: file.name, localUrl: URL.createObjectURL(file) });
  }

  async function upload() {
    if (deferred || !staged || uploading) return;
    setError('');
    setUploading(true);
    setProgress(0);
    try {
      onChange(await uploadAdminFile(pendingToFile(staged), folder, setProgress));
      setStaged(null);
    } catch (err) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  function handleDragOver(e) {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = uploading ? 'none' : 'copy';
    setDragOver(!uploading);
  }

  const link = value ? describeLink(value) : null;

  return (
    <div className="space-y-3">
      {label && <p className="text-xs font-medium text-muted-foreground">{label}</p>}

      <div className="flex gap-2">
        <Input value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder="https://... or drop a file below" />
        {value && (
          <Button type="button" variant="ghost" size="icon" onClick={() => onChange('')} className="shrink-0" aria-label="Clear">
            <X className="size-4" />
          </Button>
        )}
      </div>

      {link && (
        <div className="flex flex-wrap items-center gap-3 rounded-[2px] border border-border bg-muted/20 px-3 py-2">
          <Music4 className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-foreground">{link.file}</p>
            {link.host && <p className="truncate text-xs text-muted-foreground">{link.host}</p>}
          </div>
          <LazyPreview key={value} src={value} />
        </div>
      )}

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragEnter={handleDragOver}
        onDragOver={handleDragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          stage(e.dataTransfer.files?.[0]);
        }}
        disabled={uploading}
        className={cn(
          'flex w-full flex-col items-center gap-1 rounded-[2px] border border-dashed px-4 py-6 text-center transition-colors disabled:opacity-60',
          dragOver ? 'border-juow-accent bg-juow-accent/10' : 'border-border bg-muted/10 hover:border-juow-accent/60',
        )}
      >
        <Upload className={cn('size-5', dragOver ? 'text-foreground' : 'text-muted-foreground')} />
        <span className="text-sm font-medium text-foreground">
          {dragOver ? 'Drop to add this file' : staged ? 'Drop or choose another file' : 'Drag an audio file here, or click to choose'}
        </span>
        <span className="text-xs text-muted-foreground">
          {EXTENSIONS.join(', ')} · up to {MAX_AUDIO_BYTES / 1048576} MB
        </span>
      </button>
      <input ref={inputRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => stage(e.target.files?.[0])} />

      {staged && (
        <div className="space-y-3 rounded-[2px] border border-juow-accent/50 bg-juow-accent/5 p-3">
          <p className="truncate text-sm text-foreground">
            <span className="font-medium">{deferred ? `Pending: ${folder}/${pendingBlobName(staged)}` : `Ready to upload: ${staged.file.name}`}</span> · {formatSize(staged.file.size)}
          </p>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">File name</span>
            <Input
              value={staged.name}
              onChange={(e) => setStaged({ ...staged, name: e.target.value })}
              disabled={uploading || disabled}
              // Enter must upload, not submit (save) the whole song form.
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                upload();
              }}
            />
            <span className="mt-1 block break-all text-xs text-muted-foreground">
              Saved as {folder}/{pendingBlobName(staged)} (a name already on Blob is refused - rename it here).
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {!deferred && (
              <Button type="button" size="sm" onClick={upload} disabled={uploading} className="gap-1.5 bg-juow-accent text-black hover:bg-juow-accent/85">
                {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                {uploading ? `Uploading ${Math.round(progress)}%` : 'Upload'}
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={() => setStaged(null)} disabled={uploading || disabled}>
              {deferred ? 'Remove' : 'Cancel'}
            </Button>
            <LazyPreview key={staged.localUrl} src={staged.localUrl} />
          </div>
          {uploading && (
            <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-juow-accent transition-all" style={{ width: `${progress}%` }} />
            </div>
          )}
          {!uploading && (
            <p className="text-xs text-muted-foreground">
              {deferred ? 'Not on Blob yet - it is uploaded when you press Save and replaces the link above.' : 'Not uploaded yet: saving now keeps the current link.'}
            </p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
