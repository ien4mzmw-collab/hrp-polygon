<script setup lang="ts">
import { computed, onMounted, reactive } from 'vue'
import { requestLogin } from './api/auth'

const STORAGE_EMAIL_KEY = 'username'
const STORAGE_PASSWORD_KEY = 'password'
const STORAGE_TOKEN_KEY = 'user-token'
const LOGIN_SUCCESS_CODE = 0

const form = reactive({
  email: '',
  password: '',
  rememberMe: true,
})

const ui = reactive({
  loading: false,
  error: '',
  success: '',
})

const canSubmit = computed(() => form.email.trim() !== '' && form.password.trim() !== '')

const decodeBase64 = (value: string): string => {
  try {
    return atob(value)
  } catch {
    return ''
  }
}

const encodeBase64 = (value: string): string => btoa(value)

const handleRememberMe = () => {
  if (form.rememberMe) {
    localStorage.setItem(STORAGE_EMAIL_KEY, encodeBase64(form.email))
    localStorage.setItem(STORAGE_PASSWORD_KEY, encodeBase64(form.password))
    return
  }

  localStorage.setItem(STORAGE_EMAIL_KEY, '')
  localStorage.setItem(STORAGE_PASSWORD_KEY, '')
}

const handleLogin = async () => {
  ui.error = ''
  ui.success = ''

  if (!canSubmit.value) {
    ui.error = 'Please enter email and password.'
    return
  }

  ui.loading = true
  try {
    const response = await requestLogin({
      email: form.email.trim(),
      password: form.password,
    })

    if (response.code !== LOGIN_SUCCESS_CODE || !response.result?.accessToken) {
      ui.error = response.msg || 'Login failed.'
      return
    }

    const token = response.result.accessToken
    localStorage.setItem(STORAGE_TOKEN_KEY, token)
    handleRememberMe()
    ui.success = 'Login successful.'
  } catch (error) {
    ui.error = error instanceof Error ? error.message : 'Request failed.'
  } finally {
    ui.loading = false
  }
}

onMounted(() => {
  const savedEmail = localStorage.getItem(STORAGE_EMAIL_KEY)
  const savedPassword = localStorage.getItem(STORAGE_PASSWORD_KEY)

  if (savedEmail) {
    form.email = decodeBase64(savedEmail)
  }

  if (savedPassword) {
    form.password = decodeBase64(savedPassword)
    form.rememberMe = true
  }
})
</script>

<template>
  <main
    class="flex min-h-screen items-center justify-center bg-gradient-to-br from-blue-50 via-white to-blue-100 px-4 py-6 sm:px-6"
  >
    <section
      class="w-full max-w-md rounded-2xl border border-blue-100 bg-white p-5 shadow-[0_12px_30px_rgba(37,99,235,0.12)] sm:p-8"
    >
      <p class="m-0 mb-6 text-base font-semibold tracking-[0.18em] text-blue-500 uppercase">
        USER LOGIN
      </p>

      <form class="flex flex-col gap-4" @submit.prevent="handleLogin">
        <label class="flex flex-col gap-2 text-sm text-blue-900">
          <span class="font-medium">Email</span>
          <input
            id="txtEmail"
            v-model="form.email"
            type="email"
            name="email"
            autocomplete="on"
            placeholder="Email"
            :disabled="ui.loading"
            class="h-11 w-full rounded-lg border border-blue-200 bg-white px-3 text-blue-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-50"
          />
        </label>

        <label class="flex flex-col gap-2 text-sm text-blue-900">
          <span class="font-medium">Password</span>
          <input
            id="txtPassword"
            v-model="form.password"
            type="password"
            name="password"
            placeholder="Password"
            :disabled="ui.loading"
            class="h-11 w-full rounded-lg border border-blue-200 bg-white px-3 text-blue-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-50"
          />
        </label>

        <label class="flex items-center gap-2 text-sm text-blue-700">
          <input
            v-model="form.rememberMe"
            type="checkbox"
            :disabled="ui.loading"
            class="h-4 w-4 rounded border-blue-300 text-blue-600 focus:ring-blue-500 disabled:cursor-not-allowed"
          />
          <span>Remember Me</span>
        </label>

        <p v-if="ui.error" class="m-0 text-sm text-red-500">{{ ui.error }}</p>
        <p v-if="ui.success" class="m-0 text-sm text-emerald-600">{{ ui.success }}</p>

        <button
          class="mt-1 h-11 w-full rounded-lg bg-blue-600 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300"
          type="submit"
          :disabled="ui.loading || !canSubmit"
        >
          {{ ui.loading ? 'Logging in...' : 'Login' }}
        </button>
      </form>
    </section>
  </main>
</template>
