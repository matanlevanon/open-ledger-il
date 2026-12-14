import { unzipSync } from 'fflate';
import { ValidationError } from '../../core/errors';

export interface UnifiedFileParts {
  iniText: string;
  bkmvdataText: string;
}

/** Decodes unified-file bytes as Windows-1255 (the ITA's own encoding), falling back to UTF-8
 * when the runtime has no Windows-1255 table (some minimal ICU builds only ship Unicode). */
function decodeIsraeliText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('windows-1255').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function findEntry(files: Record<string, Uint8Array>, suffix: string): Uint8Array | null {
  const name = Object.keys(files).find((n) => n.toLowerCase().endsWith(suffix.toLowerCase()) && !n.endsWith('/'));
  return name ? files[name]! : null;
}

/**
 * R80 task 7: limits for an uploaded unified-file ZIP. The demo Ledger's BKMVDATA.TXT is about
 * 0.7 MB for a year of documents. 50 MB per entry leaves room for roughly seventy times that, and
 * stays well inside a Worker's memory. Text compresses about tenfold, so a 20 MB ZIP covers it.
 */
export const UNIFIED_ZIP_MAX_BYTES = 20 * 1024 * 1024;
export const UNIFIED_ENTRY_MAX_BYTES = 50 * 1024 * 1024;
const UNIFIED_ENTRY = /(INI|BKMVDATA)\.TXT$/i;

/** Extracts INI.TXT and BKMVDATA.TXT from an ITA unified-file (מבנה אחיד) ZIP. */
export function extractUnifiedFile(zipBytes: ArrayBuffer): UnifiedFileParts {
  if (zipBytes.byteLength > UNIFIED_ZIP_MAX_BYTES) throw new ValidationError('This ZIP is larger than 20 MB. Export a shorter period.');
  let files: Record<string, Uint8Array>;
  let tooLarge = false;
  try {
    // Only the two files the import reads are inflated, and only when their stated size fits.
    files = unzipSync(new Uint8Array(zipBytes), {
      filter: (f) => {
        if (!UNIFIED_ENTRY.test(f.name)) return false;
        if (f.originalSize > UNIFIED_ENTRY_MAX_BYTES) {
          tooLarge = true;
          return false;
        }
        return true;
      },
    });
  } catch {
    throw new ValidationError('This file is not a readable ZIP archive.');
  }
  if (tooLarge) throw new ValidationError('A file in this ZIP is larger than 50 MB. Export a shorter period.');
  const ini = findEntry(files, 'INI.TXT');
  const bkmvdata = findEntry(files, 'BKMVDATA.TXT');
  if (!ini || !bkmvdata) {
    throw new ValidationError('The ZIP must contain INI.TXT and BKMVDATA.TXT (the SUMIT unified-file export).');
  }
  return { iniText: decodeIsraeliText(ini), bkmvdataText: decodeIsraeliText(bkmvdata) };
}
