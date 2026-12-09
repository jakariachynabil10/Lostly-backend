export interface ImageComparisonResult {
  score: number;
  matched: boolean;
  details: string;
}

export interface ImageSimilarityProvider {
  compare(
    imageUrlA?: string | null,
    imageUrlB?: string | null,
  ): Promise<number | null> | number | null;
  compareWithDetails?(
    imageUrlA?: string | null,
    imageUrlB?: string | null,
  ): Promise<ImageComparisonResult> | ImageComparisonResult;
}

export class DefaultImageSimilarityService implements ImageSimilarityProvider {
  compare(imageUrlA?: string | null, imageUrlB?: string | null): number | null {
    return this.compareWithDetails(imageUrlA, imageUrlB).score;
  }

  compareWithDetails(
    imageUrlA?: string | null,
    imageUrlB?: string | null,
  ): ImageComparisonResult {
    if (imageUrlA && imageUrlB) {
      return {
        score: 0.8,
        matched: true,
        details: "Both reports include photo verification",
      };
    }
    if (imageUrlA || imageUrlB) {
      return {
        score: 0.5,
        matched: false,
        details: "Photo provided for one item",
      };
    }
    return {
      score: 0.3,
      matched: false,
      details: "No photos uploaded",
    };
  }
}

export const defaultImageSimilarityService = new DefaultImageSimilarityService();
