/**
 * WAV Encoder — кодирование Float32Array с микрофона в 16-bit PCM WAV Blob.
 * 
 * Используется для записи вокала в «Шоу Голос», так как librosa на Windows
 * без ffmpeg не может читать браузерный audio/webm.
 */

/**
 * Интерleave стерео-каналов (для моно — просто возвращает массив).
 */
function interleave(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) {
    return channels[0];
  }
  
  const length = channels[0].length;
  const result = new Float32Array(length * channels.length);
  let offset = 0;
  
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < channels.length; ch++) {
      result[offset++] = channels[ch][i];
    }
  }
  
  return result;
}

/**
 * Конвертировать Float32Array (-1.0..1.0) в Int16Array.
 */
function floatTo16BitPCM(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  
  for (let i = 0; i < input.length; i++) {
    // Клиппинг
    const s = Math.max(-1, Math.min(1, input[i]));
    // Конвертация в Int16
    output[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
  }
  
  return output;
}

/**
 * Записать строку в DataView.
 */
function writeString(view: DataView, offset: number, string: string): void {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

/**
 * Кодировать Float32Array сэмплов в WAV Blob.
 * 
 * @param samples — массив Float32Array сэмплов (один канал или несколько)
 * @param sampleRate — частота дискретизации (обычно 22050 или 44100)
 * @param numChannels — количество каналов (1 = моно)
 * @returns Blob с MIME-типом audio/wav
 */
export function encodeWav(
  samples: Float32Array | Float32Array[],
  sampleRate: number = 22050,
  numChannels: number = 1
): Blob {
  // Если передан один массив — оборачиваем в массив каналов
  const channels: Float32Array[] = Array.isArray(samples) && samples[0] instanceof Float32Array
    ? samples as Float32Array[]
    : [samples as Float32Array];
  
  // Interleave каналы
  const interleaved = interleave(channels);
  
  // Конвертация в 16-bit PCM
  const pcmData = floatTo16BitPCM(interleaved);
  
  // Размер данных
  const dataLength = pcmData.length * 2; // 2 байта на сэмпл (16-bit)
  const bufferLength = 44 + dataLength; // 44 байта — заголовок WAV
  
  // Создаём ArrayBuffer
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);
  
  // Заголовок RIFF
  writeString(view, 0, 'RIFF');
  view.setUint32(4, bufferLength - 8, true); // Размер файла минус 8 байт
  writeString(view, 8, 'WAVE');
  
  // Подчанк fmt
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);           // Размер подчанка fmt (16 для PCM)
  view.setUint16(20, 1, true);            // Формат: 1 = PCM
  view.setUint16(22, numChannels, true);  // Количество каналов
  view.setUint32(24, sampleRate, true);   // Sample rate
  view.setUint32(28, sampleRate * numChannels * 2, true); // Byte rate
  view.setUint16(32, numChannels * 2, true); // Block align
  view.setUint16(34, 16, true);           // Bits per sample
  
  // Подчанк data
  writeString(view, 36, 'data');
  view.setUint32(40, dataLength, true);
  
  // Записываем PCM-данные
  let offset = 44;
  for (let i = 0; i < pcmData.length; i++) {
    view.setInt16(offset, pcmData[i], true);
    offset += 2;
  }
  
  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Кодировать AudioBuffer (из AudioContext) в WAV Blob.
 */
export function encodeAudioBufferWav(audioBuffer: AudioBuffer): Blob {
  const channels: Float32Array[] = [];
  
  for (let i = 0; i < audioBuffer.numberOfChannels; i++) {
    channels.push(audioBuffer.getChannelData(i));
  }
  
  return encodeWav(channels, audioBuffer.sampleRate, audioBuffer.numberOfChannels);
}
