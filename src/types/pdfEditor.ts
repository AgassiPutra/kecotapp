export type PdfEditorTool =
  | 'select'
  | 'text'
  | 'whiteout'
  | 'highlight'
  | 'signature'
  | 'image';

export interface PdfSourceDocument {
  sourceId: string;
  fileName: string;
  bytes: Uint8Array;
  pageCount: number;
}

export interface EditorPageItem {
  /** Unique ID per page instance inside the editor session. */
  id: string;
  sourceId: string;
  /** 0-based page index inside the referenced source document. */
  sourcePageIndex: number;
  /** Additional clockwise rotation in degrees (0, 90, 180, 270). */
  addedRotation: 0 | 90 | 180 | 270;
  /** Selected for Split / Extract export. */
  selected: boolean;
}

export interface BaseAnnotation {
  id: string;
  pageId: string;
  /** Normalized visual coordinates (0..1) relative to rendered page viewport. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextAnnotation extends BaseAnnotation {
  kind: 'text';
  text: string;
  fontSize: number;
  color: string;
  bold?: boolean;
}

export interface WhiteoutAnnotation extends BaseAnnotation {
  kind: 'whiteout';
  fillColor: string;
  text: string;
  fontSize: number;
  textColor: string;
}

export interface HighlightAnnotation extends BaseAnnotation {
  kind: 'highlight';
  color: string;
  opacity: number;
}

export interface ImageAnnotation extends BaseAnnotation {
  kind: 'signature' | 'image';
  /** PNG or JPEG data URL. */
  dataUrl: string;
}

export type PdfAnnotation =
  | TextAnnotation
  | WhiteoutAnnotation
  | HighlightAnnotation
  | ImageAnnotation;

export interface PdfWatermarkSettings {
  enabled: boolean;
  text: string;
  opacity: number;
  fontSize: number;
  color: string;
}

export type PageNumberFormat = 'n-of-total' | 'page-n-of-total' | 'n-only';
export type PageNumberPosition = 'bottom-left' | 'bottom-center' | 'bottom-right';

export interface PdfPageNumberSettings {
  enabled: boolean;
  format: PageNumberFormat;
  position: PageNumberPosition;
  startFromPage: number;
  fontSize: number;
  color: string;
}

export interface PdfMetadataSettings {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  stripAll: boolean;
}

export interface SavedEditedPdfResult {
  outputName: string;
  outputPath?: string;
  size: number;
}
