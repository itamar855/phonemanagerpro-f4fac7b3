/** QR code (PNG em base64); null se não conseguir gerar. Carrega a biblioteca só quando precisa. */
export const qrDataUrl = async (text: string): Promise<string | null> => {
  try {
    const QR = await import("qrcode");
    return await QR.toDataURL(text, { margin: 0, width: 240, errorCorrectionLevel: "M" });
  } catch { return null; }
};
