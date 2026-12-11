const API_BASE_URL = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/+$/, '')

/** Límite del backend (10 MB) repetido aquí solo para no subir un archivo que va a ser rechazado. */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
const DOCUMENT_MIME_BY_EXTENSION: Record<string, string> = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' }

export class ApiError extends Error {
  status: number
  /** Motivo estructurado que devuelve la API (p. ej. CHANGE_HISTORY | RELATED_RECORDS). */
  reason?: string

  constructor(message: string, status: number, reason?: string) {
    super(message)
    this.status = status
    this.reason = reason
  }
}

/** URL completa de un recurso de la API, para enlaces que el navegador resuelve solo (descargas). */
export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`
}

async function failureFrom(response: Response): Promise<never> {
  if (response.status === 401) {
    window.dispatchEvent(new Event('app:unauthorized'))
  }
  const body = await response.json().catch(() => ({})) as { error?: string; reason?: string }
  throw new ApiError(body.error ?? 'No se pudo completar la solicitud', response.status, body.reason)
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(apiUrl(path), {
    ...options,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...options.headers },
  })
  if (!response.ok) await failureFrom(response)
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

/**
 * Sube un archivo como multipart/form-data sin tocar la cabecera Content-Type: el navegador pone
 * él solo el boundary. `fields` permite adjuntar campos de texto adicionales (p. ej. el anclaje de
 * una evidencia de auditoría). Las rutas de evidencia existentes siguen aceptando únicamente PDF.
 */
export async function apiUpload<T>(path: string, file: File, fields: Record<string, string> = {}, onProgress?: (progress: number) => void): Promise<T> {
  if (!/\.pdf$/i.test(file.name)) throw new ApiError('La evidencia debe ser un archivo PDF (.pdf).', 415)
  if (file.size > MAX_UPLOAD_BYTES) throw new ApiError('El PDF supera el tamaño máximo de 10 MB.', 413)
  return uploadMultipart<T>(path, file, 'application/pdf', fields, onProgress)
}

export async function apiUploadDocument<T>(path: string, file: File, onProgress?: (progress: number) => void): Promise<T> {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
  const mimeType = DOCUMENT_MIME_BY_EXTENSION[extension]
  if (!mimeType) throw new ApiError('El documento debe ser un archivo PDF, JPG o PNG.', 415)
  if (file.size > MAX_UPLOAD_BYTES) throw new ApiError('El archivo supera el tamaño máximo de 10 MB.', 413)
  return uploadMultipart<T>(path, file, mimeType, {}, onProgress)
}

async function uploadMultipart<T>(path: string, file: File, mimeType: string, fields: Record<string, string>, onProgress?: (progress: number) => void): Promise<T> {
  const form = new FormData()
  const blob = new Blob([await file.arrayBuffer()], { type: mimeType })
  form.append('file', blob, file.name)
  for (const [key, value] of Object.entries(fields)) {
    if (value) form.append(key, value)
  }
  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', apiUrl(path))
    request.withCredentials = true
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100))
    })
    request.addEventListener('error', () => reject(new ApiError('No se pudo completar la subida.', 0)))
    request.addEventListener('load', () => {
      let body: { error?: string; reason?: string } & T
      try {
        body = JSON.parse(request.responseText) as { error?: string; reason?: string } & T
      } catch {
        reject(new ApiError('La respuesta del servidor no es válida.', request.status))
        return
      }
      if (request.status === 401) window.dispatchEvent(new Event('app:unauthorized'))
      if (request.status < 200 || request.status >= 300) {
        reject(new ApiError(body.error ?? 'No se pudo completar la solicitud', request.status, body.reason))
        return
      }
      onProgress?.(100)
      resolve(body as T)
    })
    request.send(form)
  })
}
