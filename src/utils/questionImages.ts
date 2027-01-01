export const MAX_IMAGES_PER_FIELD = 6;
export const MAX_SINGLE_IMAGE_CHARS = 340000;
export const MAX_MULTI_IMAGE_ITEM_CHARS = 175000;
export const MAX_QUESTION_TOTAL_IMAGE_CHARS = 760000;

export function getQuestionImages(item?: {
  imageUrl?: string;
  imageUrls?: string[];
}): string[] {
  if (!item) return [];
  const rawList: string[] = [];
  if (Array.isArray(item.imageUrls)) {
    for (const u of item.imageUrls) {
      if (typeof u === 'string' && u.trim()) {
        rawList.push(u.trim());
      }
    }
  }
  if (rawList.length === 0 && typeof item.imageUrl === 'string' && item.imageUrl.trim()) {
    rawList.push(item.imageUrl.trim());
  }
  return Array.from(new Set(rawList));
}

export function getExplanationImages(item?: {
  explanationImageUrl?: string;
  explanationImageUrls?: string[];
}): string[] {
  if (!item) return [];
  const rawList: string[] = [];
  if (Array.isArray(item.explanationImageUrls)) {
    for (const u of item.explanationImageUrls) {
      if (typeof u === 'string' && u.trim()) {
        rawList.push(u.trim());
      }
    }
  }
  if (
    rawList.length === 0 &&
    typeof item.explanationImageUrl === 'string' &&
    item.explanationImageUrl.trim()
  ) {
    rawList.push(item.explanationImageUrl.trim());
  }
  return Array.from(new Set(rawList));
}

export function sanitizeImageArrayForFirestore(
  urls?: string[],
  fallbackSingle?: string,
  maxPerItem = 350000,
  maxTotal = 460000,
): string[] {
  const candidates = getQuestionImages({ imageUrl: fallbackSingle, imageUrls: urls });
  const kept: string[] = [];
  let total = 0;
  for (const url of candidates) {
    if (kept.length >= MAX_IMAGES_PER_FIELD) break;
    if (!url || url.length > maxPerItem) continue;
    if (total + url.length > maxTotal && kept.length > 0) break;
    kept.push(url);
    total += url.length;
  }
  return kept;
}
