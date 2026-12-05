import { useEffect, useRef, useState } from 'react';
import { readFiles, type ImportResult } from '../lib/importers';
import type { Dataset } from '../lib/types';
import { fmtNum } from '../lib/format';

interface Props {
  open: boolean;
  onClose: () => void;
  onApply: (dataset: Dataset) => void;
  onDemo: () => void;
}

const FORMATS = ['Nightscout JSON', 'Nightscout CSV', 'Dexcom Clarity CSV', 'LibreView CSV', 'Generic CSV'];

export default function ImportDialog({ open, onClose, onApply, onDemo }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  useEffect(() => {
    if (!open) {
      setResult(null);
      setBusy(false);
      setDragging(false);
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  const ingest = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setBusy(true);
    setResult(null);
    try {
      const parsed = await readFiles(list);
      setResult(parsed);
    } catch (error) {
      setResult({
        warnings: [],
        error: error instanceof Error ? error.message : 'Could not read those files.',
      });
    } finally {
      setBusy(false);
      setDragging(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <p className="panel-kicker">Data</p>
            <h2 id="import-title">Bring your own history</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close import dialog">
            ×
          </button>
        </div>

        <p className="modal-copy">
          Drop an export from Nightscout, Dexcom Clarity, LibreView or any CSV with a timestamp and
          glucose column. Files are parsed in this browser tab and never uploaded.
        </p>

        <div
          className={dragging ? 'dropzone dragging' : 'dropzone'}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            void ingest(event.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click();
          }}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".json,.csv,.txt,application/json,text/csv"
            hidden
            onChange={(event) => {
              if (event.target.files) void ingest(event.target.files);
              event.target.value = '';
            }}
          />
          <span className="dropzone-icon">↥</span>
          <strong>{busy ? 'Reading files…' : 'Drop files here or browse'}</strong>
          <span>JSON or CSV · up to 40 MB per file</span>
        </div>

        <div className="format-chips">
          {FORMATS.map((format) => (
            <span key={format} className="format-chip">
              {format}
            </span>
          ))}
        </div>

        {result?.error && <div className="import-error">{result.error}</div>}

        {result?.warnings.map((warning) => (
          <div key={warning} className="import-warning">
            {warning}
          </div>
        ))}

        {result?.dataset && (
          <div className="import-summary">
            <div className="import-summary-head">
              <strong>{result.dataset.name}</strong>
              <span>{result.dataset.source}</span>
            </div>
            <div className="import-stats">
              <div>
                <span>Readings</span>
                <strong>{fmtNum(result.dataset.samples.length)}</strong>
              </div>
              <div>
                <span>Carb entries</span>
                <strong>{fmtNum(result.dataset.carbs.length)}</strong>
              </div>
              <div>
                <span>Boluses</span>
                <strong>{fmtNum(result.dataset.boluses.length)}</strong>
              </div>
              <div>
                <span>Baseline ISF</span>
                <strong>{fmtNum(result.dataset.baseline?.isf ?? 0, 1)}</strong>
              </div>
            </div>
            {result.dataset.notes && (
              <ul className="import-notes">
                {result.dataset.notes.slice(0, 3).map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="modal-actions">
          <button className="ghost-button" onClick={onDemo}>
            Use demo cohort
          </button>
          <button
            className="primary-button"
            disabled={!result?.dataset}
            onClick={() => {
              if (result?.dataset) onApply(result.dataset);
            }}
          >
            Use this data
          </button>
        </div>
      </div>
    </div>
  );
}
