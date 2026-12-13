import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { DatabaseService } from '../../src/services/DatabaseService';
import { isQuotaError, StorageQuotaError } from '../../src/utils/storage';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

describe('storage quota handling', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => { vi.restoreAllMocks(); });

  it('recognises quota errors across browsers', () => {
    expect(isQuotaError(new StorageQuotaError())).toBe(true);
    expect(isQuotaError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaError({ code: 22 })).toBe(true);
    expect(isQuotaError(new Error('boom'))).toBe(false);
  });

  it('purges orphaned images and retries when storage is full', async () => {
    const db = new DatabaseService();
    const orphan = await db.createImageAsset({
      filename: 'old.png', mimeType: 'image/png', width: 10, height: 10,
      fileSize: 1000, dataUrl: PNG, thumbnailUrl: PNG
    });
    const session = await db.createSession({ name: 'S', isTemporary: false, pageWidth: 8.5, pageHeight: 11 });
    const area = await db.createButtonArea({
      sessionId: session.id, x: 4, y: 4, diameter: 2.75, imageAssetId: null,
      cropX: 0.5, cropY: 0.5, zoom: 1, rotation: 0
    });

    // First write of the button area throws a quota error, then succeeds once space is freed
    const realSet = Storage.prototype.setItem;
    let failed = false;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (!failed && k.startsWith('buttonArea:')) {
        failed = true;
        throw new DOMException('full', 'QuotaExceededError');
      }
      return realSet.call(this, k, v);
    });

    const updated = await db.updateButtonArea(area.id, { diameter: 3 });
    expect(updated.diameter).toBe(3);
    expect(await db.getImageAsset(orphan.id)).toBeNull();
  });

  it('keeps images that a button still uses', async () => {
    const db = new DatabaseService();
    const img = await db.createImageAsset({
      filename: 'a.png', mimeType: 'image/png', width: 10, height: 10,
      fileSize: 1000, dataUrl: PNG, thumbnailUrl: PNG
    });
    const session = await db.createSession({ name: 'S', isTemporary: false, pageWidth: 8.5, pageHeight: 11 });
    await db.createButtonArea({
      sessionId: session.id, x: 4, y: 4, diameter: 2.75, imageAssetId: img.id,
      cropX: 0.5, cropY: 0.5, zoom: 1, rotation: 0
    });
    await db.initialize();
    expect(await db.getImageAsset(img.id)).not.toBeNull();
  });
});
