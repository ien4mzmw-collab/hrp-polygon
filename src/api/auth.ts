import http from './http'

interface ApiResponse<T> {
  code: number
  msg: string
  result: T
}

interface LoginResult {
  accessToken: string
}

export const requestLogin = async (payload: { email: string; password: string }) => {
  const { data } = await http.post<ApiResponse<LoginResult>>('/user/login', payload)
  return data
}
