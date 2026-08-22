export interface ChatSource {
 content: string;
  score: number;
  source: string;
  page: number;
}

export interface ChatResponse {
  success: boolean;
  question?: string;
  reply?: string;
  sources?: ChatSource[];
  error?: string;
}

export interface ChatRequestPayload {
  message: string;
}
