/**
 * Recorded Agnes gateway bodies, byte-identical to research/providers/agnes/raw/*.
 *
 * Generated from the 2026-11-26 live rerun (and the build-session oversized
 * probes). Never hand-edit: every string is JSON.stringify of the recorded
 * file so a transcription error cannot masquerade as a vendor behaviour. Each
 * constant names its source file in the comment.
 */

export const RECORDED_BODIES = {
  /** raw/build-overflow-intl-agnes-2.5-flash.body (HTTP 400) */
  OVERFLOW_INTL_2_5_FLASH: "{\"error\":{\"message\":\"***.ContextWindowExceededError: ***.BadRequestError: ContextWindowExceededError: OpenAIException - {\\\"object\\\":\\\"error\\\",\\\"message\\\":\\\"The input (700312 tokens) is longer than the model's context length (524288 tokens).\\\",\\\"type\\\":\\\"BadRequestError\\\",\\\"param\\\":null,\\\"code\\\":400}\\nmodel=agnes-2.5-flash\",\"type\":\"invalid_request_error\",\"param\":\"\",\"code\":\"400\"}}",
  /** HTTP status for {@link OVERFLOW_INTL_2_5_FLASH} */
  OVERFLOW_INTL_2_5_FLASH_STATUS: 400,
  /** raw/build-overflow-intl-agnes-3.0-flash.body (HTTP 400) */
  OVERFLOW_INTL_3_0_FLASH: "{\"error\":{\"message\":\"***.ContextWindowExceededError: ***.BadRequestError: ContextWindowExceededError: OpenAIException - {\\\"object\\\":\\\"error\\\",\\\"message\\\":\\\"The input (700074 tokens) is longer than the model's context length (524288 tokens).\\\",\\\"type\\\":\\\"BadRequestError\\\",\\\"param\\\":null,\\\"code\\\":400}\\nmodel=agnes-3.0-flash\",\"type\":\"invalid_request_error\",\"param\":\"\",\"code\":\"400\"}}",
  /** HTTP status for {@link OVERFLOW_INTL_3_0_FLASH} */
  OVERFLOW_INTL_3_0_FLASH_STATUS: 400,
  /** raw/build-overflow-cn-agnes-3.0-flash.body (HTTP 400) */
  OVERFLOW_CN_3_0_FLASH: "{\"error\":{\"message\":\"***.ContextWindowExceededError: ***.BadRequestError: ContextWindowExceededError: OpenAIException - {\\\"object\\\":\\\"error\\\",\\\"message\\\":\\\"The input (700074 tokens) is longer than the model's context length (524288 tokens).\\\",\\\"type\\\":\\\"BadRequestError\\\",\\\"param\\\":null,\\\"code\\\":400}\\nmodel=agnes-3.0-flash\",\"type\":\"invalid_request_error\",\"param\":\"\",\"code\":\"400\"}}",
  /** HTTP status for {@link OVERFLOW_CN_3_0_FLASH} */
  OVERFLOW_CN_3_0_FLASH_STATUS: 400,
  /** raw/o1-intl-nomodel.body (HTTP 401) */
  AUTH_INTL_INVALID_TOKEN: "{\"error\":{\"code\":\"\",\"message\":\"Invalid token (request id: 20261126173206561550547WURzOgMT)\",\"type\":\"AgnesAI_error\"}}",
  /** HTTP status for {@link AUTH_INTL_INVALID_TOKEN} */
  AUTH_INTL_INVALID_TOKEN_STATUS: 401,
  /** raw/o3-intl-noauth.body (HTTP 401) */
  AUTH_INTL_NO_TOKEN: "{\"error\":{\"code\":\"\",\"message\":\"Token not provided (request id: 20261126173208968452958vWehBNYA)\",\"type\":\"AgnesAI_error\"}}",
  /** HTTP status for {@link AUTH_INTL_NO_TOKEN} */
  AUTH_INTL_NO_TOKEN_STATUS: 401,
  /** raw/o6-cn-badkey-realmodel.body (HTTP 401) */
  AUTH_CN_INVALID_TOKEN: "{\"error\":{\"code\":\"\",\"message\":\"无效的令牌 (request id: 20261126173222658221517JOXwB6D9)\",\"type\":\"AgnesAI_error\"}}",
  /** HTTP status for {@link AUTH_CN_INVALID_TOKEN} */
  AUTH_CN_INVALID_TOKEN_STATUS: 401,
  /** raw/o4-cn-noauth.body (HTTP 401) */
  AUTH_CN_NO_TOKEN: "{\"error\":{\"code\":\"\",\"message\":\"未提供令牌 (request id: 2026112617321044224568n4Y3lzBc)\",\"type\":\"AgnesAI_error\"}}",
  /** HTTP status for {@link AUTH_CN_NO_TOKEN} */
  AUTH_CN_NO_TOKEN_STATUS: 401,
  /** raw/g1-reffort-bogus.body (HTTP 403) */
  QUOTA_CN_PRO: "{\"error\":{\"message\":\"预扣费失败，用户剩余额度: ￥0.000100，需要预扣: ￥0.001000 (request id: 20261126173905608508829m71qGlh3)\",\"type\":\"AgnesAI_error\",\"param\":\"\",\"code\":\"insufficient_user_quota\"}}",
  /** HTTP status for {@link QUOTA_CN_PRO} */
  QUOTA_CN_PRO_STATUS: 403,
  /** raw/i3-pro-reffort-bogus.body (HTTP 403) */
  QUOTA_INTL_PRO: "{\"error\":{\"message\":\"Failed to pre-consume quota, remaining: ＄0.000010, required: ＄0.000100 (request id: 20261126173925285355186DF4Q60WR)\",\"type\":\"AgnesAI_error\",\"param\":\"\",\"code\":\"insufficient_user_quota\"}}",
  /** HTTP status for {@link QUOTA_INTL_PRO} */
  QUOTA_INTL_PRO_STATUS: 403,
  /** raw/o2-cn-nomodel.body (HTTP 404) */
  MODEL_NOT_FOUND_CN: "{\"error\":{\"code\":\"model_not_found\",\"message\":\"当前分组不支持模型 __definitely_not_a_model__，请更换模型后重试 (request id: 20261126173207796968110vgMVVFxm)\",\"type\":\"AgnesAI_error\"}}",
  /** HTTP status for {@link MODEL_NOT_FOUND_CN} */
  MODEL_NOT_FOUND_CN_STATUS: 404,
  /** raw/s4-cn-nonexistent.body (HTTP 404) */
  BAD_ROUTE_CN: "{\"error\":{\"message\":\"Invalid URL (POST /v1/definitely_not_a_route)\",\"type\":\"invalid_request_error\",\"param\":\"\",\"code\":\"\"}}",
  /** HTTP status for {@link BAD_ROUTE_CN} */
  BAD_ROUTE_CN_STATUS: 404,
  /** raw/cap-cn-agnes-2.5-pro-theta.body (HTTP 400) */
  CAP_REJECTION_THETA_CN: "{\"error\":{\"message\":\"max_tokens 不能超过 65536 (request id: 20261126173818744974244sP3obOkG)\",\"type\":\"AgnesAI_error\",\"param\":\"\",\"code\":\"invalid_request\"}}",
  /** HTTP status for {@link CAP_REJECTION_THETA_CN} */
  CAP_REJECTION_THETA_CN_STATUS: 400,
  /** raw/models-cn.json (live 2026-11-26, valid regional key) */
  MODELS_CN: "{\"data\":[{\"id\":\"agnes-2.5-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-2.5-pro\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-2.5-pro-alpha\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-2.5-pro-beta\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-2.5-pro-theta\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-3.0-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-3.0-pro\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-image-2.1-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-image-2.5-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-sys1-1.0\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"systemone\"]},{\"id\":\"agnes-video-2.5\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-video-2.5-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]}],\"object\":\"list\",\"success\":true}",
  /** raw/models-intl-live.json (live 2026-11-26, valid regional key) */
  MODELS_INTL: "{\"data\":[{\"id\":\"agnes-2.5-pro-alpha\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-2.5-pro-theta\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-video-2.5-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-3.0-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-image-2.1-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-video-2.5\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-image-2.0-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-2.5-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-3.0-pro\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-2.5-pro\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-2.5-pro-beta\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-image-2.5-flash\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"openai\"]},{\"id\":\"agnes-sys1-1.0\",\"object\":\"model\",\"created\":1626777600,\"owned_by\":\"custom\",\"supported_endpoint_types\":[\"systemone\"]}],\"object\":\"list\",\"success\":true}",
} as const;
