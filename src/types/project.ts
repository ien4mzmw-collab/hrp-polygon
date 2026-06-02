export interface ProjectItem {
  projectId: number
  name: string
  projectUUID: string
  code: string
  projectCode: string | null
  description: string
  address: string
  coverUrl: string
  thumbnailUrl: string
  startDate: string
  expectedEndDate: string
  modifiedDate: string
}

export interface CompanyProjects {
  companyId: number
  companyName: string
  organizationId: string
  projects: ProjectItem[]
}
