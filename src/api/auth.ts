import type { ApiResponse } from '../types/api'
import type { LoginResult } from '../types/auth'
import http from './http'

export const requestLogin = async (payload: { email: string; password: string }) => {
  const { data } = await http.post<ApiResponse<LoginResult>>('/user/login', payload)
  return data
}
