<script setup lang="ts">
import type { CompanyProjects } from '../../types/project'
import ProjectCard from './ProjectCard.vue'

defineProps<{
  company: CompanyProjects
}>()
</script>

<template>
  <article class="rounded-xl border border-blue-100 bg-blue-50/30 p-3 sm:p-4">
    <h2 class="m-0 text-base font-semibold text-blue-900">
      {{ company.companyName }}
      <span class="text-sm font-normal text-blue-600">({{ company.projects.length }})</span>
    </h2>

    <div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      <ProjectCard v-for="project in company.projects" :key="project.projectUUID" :project="project" />
    </div>
  </article>
</template>
