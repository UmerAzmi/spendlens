import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export type ExportMode = 'save' | 'share';

/**
 * Ensures legacy Android 10 & older storage permission when writing to Directory.Documents.
 * On Android 11+, app-owned files in Documents/SpendLens/ need NO permission prompt at all!
 */
async function ensureDocumentsReady(): Promise<void> {
  try {
    const status = await Filesystem.checkPermissions();
    if (status.publicStorage !== 'granted') {
      await Filesystem.requestPermissions().catch(() => {});
    }
  } catch {
    // Android 11+ scoped storage doesn't need runtime request for app-created Documents files
  }
}

/**
 * Saves text content directly into Documents/SpendLens/<fileName> on Android
 * (no Share sheet forced!) OR opens Share sheet when mode === 'share'.
 */
export async function exportTextFile(
  fileName: string,
  content: string,
  mimeType: string,
  mode: ExportMode = 'save'
): Promise<{ saved: boolean; message: string; path?: string }> {
  if (Capacitor.isNativePlatform()) {
    if (mode === 'save') {
      await ensureDocumentsReady();
      try {
        const relPath = `SpendLens/${fileName}`;
        await Filesystem.writeFile({
          path: relPath,
          data: content,
          directory: Directory.Documents,
          encoding: Encoding.UTF8,
          recursive: true,
        });
        return {
          saved: true,
          message: `Saved to Documents/${relPath}`,
          path: `Documents/${relPath}`,
        };
      } catch {
        // Safe fallback inside app-specific external storage (always writable, visible via Files/USB)
        const relPath = `SpendLens/${fileName}`;
        await Filesystem.writeFile({
          path: relPath,
          data: content,
          directory: Directory.Data,
          encoding: Encoding.UTF8,
          recursive: true,
        });
        return {
          saved: true,
          message: `Saved inside app storage: ${relPath}`,
          path: relPath,
        };
      }
    }

    // Explicit Share mode
    try {
      const written = await Filesystem.writeFile({
        path: fileName,
        data: content,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      await Share.share({
        title: fileName,
        text: `SpendLens export: ${fileName}`,
        url: written.uri,
        dialogTitle: 'Share file',
      });
      return { saved: true, message: `Shared ${fileName}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Share cancelled';
      if (/cancel/i.test(msg)) return { saved: false, message: 'Share cancelled' };
      throw err;
    }
  }

  // Browser download
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, message: `Downloaded ${fileName}` };
}

/**
 * Saves binary content (.xlsx) directly to Documents/SpendLens/<fileName> on Android
 * OR opens Share sheet when mode === 'share'.
 */
export async function exportBinaryFile(
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
  mode: ExportMode = 'save'
): Promise<{ saved: boolean; message: string; path?: string }> {
  if (Capacitor.isNativePlatform()) {
    const base64 = uint8ToBase64(bytes);

    if (mode === 'save') {
      await ensureDocumentsReady();
      try {
        const relPath = `SpendLens/${fileName}`;
        await Filesystem.writeFile({
          path: relPath,
          data: base64,
          directory: Directory.Documents,
          recursive: true,
        });
        return {
          saved: true,
          message: `Saved to Documents/${relPath}`,
          path: `Documents/${relPath}`,
        };
      } catch {
        const relPath = `SpendLens/${fileName}`;
        await Filesystem.writeFile({
          path: relPath,
          data: base64,
          directory: Directory.Data,
          recursive: true,
        });
        return {
          saved: true,
          message: `Saved inside app storage: ${relPath}`,
          path: relPath,
        };
      }
    }

    try {
      const written = await Filesystem.writeFile({
        path: fileName,
        data: base64,
        directory: Directory.Cache,
      });
      await Share.share({
        title: fileName,
        text: `SpendLens Excel report: ${fileName}`,
        url: written.uri,
        dialogTitle: 'Share Excel file',
      });
      return { saved: true, message: `Shared ${fileName}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Share cancelled';
      if (/cancel/i.test(msg)) return { saved: false, message: 'Share cancelled' };
      throw err;
    }
  }

  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, message: `Downloaded ${fileName}` };
}
