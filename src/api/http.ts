import axios, { type InternalAxiosRequestConfig } from 'axios'
import { STORAGE_TOKEN_KEY } from '../constants/storage'

const http = axios.create({
  baseURL: 'https://app-api-uat.chaintechdev.com/hrp_api/api/eng/',
  timeout: 30_000,
})

http.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = localStorage.getItem(STORAGE_TOKEN_KEY)
  if (token) {
    config.headers.Authorization = 'Bearer ' + token
  }
  return config
})

export default http
