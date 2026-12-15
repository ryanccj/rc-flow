export interface InferenceRequest {
  requestId: string;
  tenantId: string;
  model: string;
  prompt: string;
}

export interface InferenceResponse {
  requestId: string;
  output: string;
  latencyMs: number;
}
