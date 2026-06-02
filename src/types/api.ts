export interface ApiResponse<T> {
  code: number
  msg: string
  result: T
}
