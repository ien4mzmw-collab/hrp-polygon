import { onMounted, reactive } from 'vue'
import { STORAGE_EMAIL_KEY, STORAGE_PASSWORD_KEY } from '../constants/storage'
import { decodeBase64, encodeBase64 } from '../utils/base64'

export const useRememberCredentials = () => {
  const form = reactive({
    email: '',
    password: '',
    rememberMe: true,
  })

  const persistCredentials = () => {
    if (form.rememberMe) {
      localStorage.setItem(STORAGE_EMAIL_KEY, encodeBase64(form.email))
      localStorage.setItem(STORAGE_PASSWORD_KEY, encodeBase64(form.password))
      return
    }

    localStorage.setItem(STORAGE_EMAIL_KEY, '')
    localStorage.setItem(STORAGE_PASSWORD_KEY, '')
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

  return { form, persistCredentials }
}
