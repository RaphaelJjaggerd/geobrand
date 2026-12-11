import { useEffect, useState } from 'react'

import { authClient, ensureGuest } from './guest'
import { defaultNickname } from './nickname'

/** The signed-in account, null for a guest, or undefined until the session has been read. */
export function useAccount() {
  const [account, setAccount] = useState<{ nickname: string } | null>()

  useEffect(() => {
    ensureGuest()
      .then(() => authClient.getSession())
      .then(({ data }) => {
        const user = data?.user
        if (!user || user.isAnonymous) return setAccount(null)
        // accounts made before nicknames had a default have none
        setAccount({ nickname: user.nickname || defaultNickname(user.name, user.email) })
      })
      // the screen then treats the player as a guest
      .catch((error) => {
        console.error(error)
        setAccount(null)
      })
  }, [])

  return account
}
