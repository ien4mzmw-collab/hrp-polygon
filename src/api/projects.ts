import type { ApiResponse } from '../types/api'
import type { CompanyProjects } from '../types/project'
import http from './http'

export const requestCompanyProjects = async () => {
  const { data } = await http.get<ApiResponse<CompanyProjects[]>>('/v3/HRP3/getCompanyProjects')
  return data
}
