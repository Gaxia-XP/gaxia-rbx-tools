/**
 * blender/lib/result.mjs
 * Turn an add-on result into MCP content. A result carrying `image_base64`
 * becomes a JSON text block (without the bytes) plus an image block, so the
 * model sees the picture instead of a wall of base64.
 */
export function toContent(result) {
  const isError = !!(result && typeof result === "object" && result.error);
  if (result && typeof result === "object" && typeof result.image_base64 === "string") {
    const { image_base64: data, mime = "image/png", ...rest } = result;
    return {
      content: [
        { type: "text", text: JSON.stringify(rest) },
        { type: "image", data, mimeType: mime },
      ],
      ...(isError ? { isError: true } : {}),
    };
  }
  return { content: [{ type: "text", text: JSON.stringify(result) }], ...(isError ? { isError: true } : {}) };
}
