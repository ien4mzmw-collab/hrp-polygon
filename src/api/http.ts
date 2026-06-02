import axios, { type InternalAxiosRequestConfig } from 'axios'

const TOKEN_STORAGE_KEY = 'user-token'

const http = axios.create({
  baseURL: 'https://app-api-uat.chaintechdev.com/hrp_api/api/eng/',
  timeout: 30_000,
})

http.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY)
  if (token) {
    config.headers.Authorization = 'Bearer ' + token
  }
  return config
})

export default http
