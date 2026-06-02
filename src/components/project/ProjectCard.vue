<script setup lang="ts">
import { useRouter } from 'vue-router'
import type { ProjectItem } from '../../types/project'
import { normalizeDate } from '../../utils/date'

const props = defineProps<{
  project: ProjectItem
}>()

const router = useRouter()

const goToProjectMap = async () => {
  await router.push({
    name: 'project-map',
    params: {
      projectUUID: props.project.projectUUID,
    },
  })
}
</script>

<template>
  <article
    class="cursor-pointer rounded-lg border border-blue-100 bg-white p-3 shadow-sm transition hover:border-blue-300 hover:shadow-md"
    role="button"
    tabindex="0"
    @click="goToProjectMap"
    @keydown.enter="goToProjectMap"
  >
    <p class="m-0 text-sm font-semibold text-blue-900">{{ project.name }}</p>
    <p class="m-0 mt-1 text-xs text-blue-600">
      {{ project.code || project.projectCode || 'No project code' }}
    </p>
    <p class="m-0 mt-2 text-xs text-blue-700">Project ID: {{ project.projectId }}</p>
    <p class="m-0 mt-1 text-xs text-blue-700">
      Duration: {{ normalizeDate(project.startDate) }} ~ {{ normalizeDate(project.expectedEndDate) }}
    </p>
    <p v-if="project.description" class="m-0 mt-2 text-xs text-blue-800">
      {{ project.description }}
    </p>
  </article>
</template>
