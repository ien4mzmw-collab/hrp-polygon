import type { ApiResponse } from '../types/api'
import type { CompanyProjects, PartIndexProjectItem } from '../types/project'
import http from './http'

export const requestCompanyProjects = async () => {
  const { data } = await http.get<ApiResponse<CompanyProjects[]>>('/v3/HRP3/getCompanyProjects')
  return data
}

export const requestPartIndex = async () => {
  const { data } = await http.post<ApiResponse<PartIndexProjectItem[]>>(
    'https://ssss-api-uat.chaintechdev.com/ssss_land_agent_service/api/eng/Part/getPartIndex',
    {},
    {
      headers: {
        accept: 'en',
        'content-type': 'application/json',
      },
    },
  )
  return data
}
