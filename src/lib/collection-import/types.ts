export interface ImportedCollectionEntry {
  externalId: string;
  title: string;
  originalTitle?: string;
  releaseYear?: number;
  mediaType?: string;
  rating?: { value: number; min: number; max: number };
  ratedAt?: string;
}

export interface CollectionImportDiagnostics {
  pages: number;
  rows: number;
  uniqueIds: number;
  validRatings: number;
  unratedRows: number;
  parseErrors: { page: number; row?: number; message: string }[];
}

export type CollectionImportError =
  | "invalid_input"
  | "private_profile"
  | "captcha"
  | "authorization_required"
  | "network_error"
  | "response_limit"
  | "unexpected_structure"
  | "incomplete_collection";

export type CollectionImportResult = { diagnostics: CollectionImportDiagnostics } & (
  | { ok: true; source: { provider: string; collectionId: string }; entries: ImportedCollectionEntry[] }
  | { ok: false; error: CollectionImportError }
);

export interface CollectionImportProvider {
  readonly id: string;
  fetchCollection(input: string): Promise<CollectionImportResult>;
}
