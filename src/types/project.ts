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
  longitude: number | string | null
  latitude: number | string | null
}

export interface CompanyProjects {
  companyId: number
  companyName: string
  organizationId: string
  projects: ProjectItem[]
}

export interface PartCoordinate {
  lon: number
  lat: number
}

export interface PartItem {
  partUUID: string
  projectUUID: string
  partName: string
  coordinates: PartCoordinate[]
}

export interface PartIndexProjectItem {
  projectUUID: string
  projectName: string
  projectCode: string
  parts: PartItem[]
}
