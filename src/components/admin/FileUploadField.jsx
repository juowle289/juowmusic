import { useEffect, useRef, useState } from 'react';
import { Loader2, Upload, X } from 'lucide-react';
import AudioUploadField from '@/components/admin/AudioUploadField';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { pendingBlobName, uploadAdminFile, validateUploadFile } from '@/lib/blobUpload';
import { cn } from '@/lib/utils';

/**
 * A URL field that can also be filled by uploading a file straight to Vercel Blob. Pass
 * `kind="image"` or `kind="audio"`; audio has its own field (drag & drop, rename before upload,
 * preview on demand - see AudioUploadField). For images, with `fileName` the upload is stored as
 * `<folder>/<fileName>.<ext>` (replacing an earlier one).
 *
 * With `pending` + `onPendingChange` nothing is uploaded here: the picked file is handed to the
 * form, which uploads it when it is saved.
 */
export default function FileUploadField(props) {
  return props.kind === 'audio' ? <AudioUploadField {...props} /> : <ImageUploadField {...props} />;
}

function ImageUploadField({ label, value, onChange, folder, kind = 'image', accept, fileName, pending, onPendingChange, disabled }) {
  const inputRef = useRef(null);
  const deferred = Boolean(onPendingChange);
  // The local preview URL lives exactly as long as the pending file.
  const localUrl = pending?.localUrl;
  useEffect(() => {
    if (!localUrl) return undefined;
    return () => URL.revokeObjectURL(localUrl);
  }, [localUrl]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  async function handleFile(file) {
    if (!file) return;
    setError('');
    // fileName === '' means "named after something that isn't filled in yet".
    if (fileName !== undefined && !fileName) {
      setError('Fill in the name above first - the file is named after it.');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    const problem = validateUploadFile(file, kind);
    if (problem) {
      setError(problem);
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    if (deferred) {
      const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase() ?? file.type.split('/')[1];
      onPendingChange({ file, ext, type: file.type, name: file.name, localUrl: URL.createObjectURL(file) });
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    setUploading(true);
    setProgress(0);
    try {
      const url = await uploadAdminFile(file, folder, setProgress, { fileName });
      onChange(url);
    } catch (err) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
      // Lets the same file be picked again after an error/clear.
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div>
      {label && <p className="mb-1.5 text-xs font-medium text-muted-foreground">{label}</p>}

      <div className="flex items-start gap-3">
        <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/30">
          {localUrl || value ? (
            <img src={localUrl || value} alt="" className="size-full object-cover" />
          ) : (
            <Upload className="size-5 text-muted-foreground" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex gap-2">
            <Input
              value={value || ''}
              onChange={(e) => onChange(e.target.value)}
              placeholder="https://... or upload a file"
            />
            <Button
              type="button"
              variant="outline"
              size="default"
              onClick={() => inputRef.current?.click()}
              disabled={uploading || disabled}
              className="shrink-0"
              aria-label="Choose a file"
            >
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            </Button>
            {value && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onChange('')}
                className="shrink-0"
                aria-label="Clear"
              >
                <X className="size-4" />
              </Button>
            )}
          </div>

          <input
            ref={inputRef}
            type="file"
            accept={accept ?? 'image/*'}
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />

          {pending && (
            <div className="space-y-2 rounded-[2px] border border-juow-accent/50 bg-juow-accent/5 p-2.5">
              <p className="break-all text-xs font-medium text-foreground">
                Pending: {folder}/{pendingBlobName(pending)}
              </p>
              <div className="flex gap-2">
                <Input
                  value={pending.name}
                  onChange={(e) => onPendingChange({ ...pending, name: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                  disabled={disabled}
                  aria-label="Pending file name"
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => onPendingChange(null)} disabled={disabled}>
                  Remove
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Not on Blob yet - it is uploaded when you press Save and replaces the link above.</p>
            </div>
          )}

          {uploading && (
            <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={cn('h-full rounded-full bg-juow-accent transition-all')}
                style={{ width: `${progress}%` }}
              />
            </div>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
      </div>
    </div>
  );
}
