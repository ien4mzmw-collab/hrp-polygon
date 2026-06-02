export const decodeBase64 = (value: string): string => {
  try {
    return atob(value)
  } catch {
    return ''
  }
}

export const encodeBase64 = (value: string): string => btoa(value)
