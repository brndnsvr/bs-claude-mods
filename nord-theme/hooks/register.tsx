import type { EngineInterface, Register, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

// Nord, dark only: Polar Night surfaces, Snow Storm text, Frost and Aurora roles.
const { theme, problems } = makeColors({
  label: 'Nord',
  only: 'dark',
  codeTheme: { dark: 'nord' },
  roles: { accent: '#88C0D0', danger: '#BF616A', success: '#A3BE8C', warning: '#EBCB8B', pro: '#B48EAD' },
  dark: {
    gray: {
      anchors: {
        // The darkest layer (the sidebar) sits a step above nord0; menus top out at nord1.
        'surface-0': '#343A47',
        'surface-1': '#373E4B',
        'surface-2': '#3A414E',
        'surface-3': '#3B4252',
        'text-primary': '#ECEFF4',
        'text-secondary': '#D8DEE9',
        'text-muted': '#8F98A8', // also the prompt's suggestion text; dimmest that Desktop still paints
      },
    },
  },
})

export const NORD_PROBLEMS = problems

const LOOK: ThemeSetArgs = {
  colors: theme,
}

const COMMAND = 'nord'

async function apply($: EngineInterface): Promise<string> {
  const unpainted = problems.find(line => line.startsWith("Desktop won't paint"))

  if (unpainted !== undefined) {
    $.ui.log(`nord-theme: ${unpainted}`)
  }
  const set = await $.theme.set(LOOK)

  return set.isDrawn ? 'Nord applied.' : `Nord set, but this window may not draw it: ${set.reason}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({ name: COMMAND, description: 'Re-apply the Nord theme ("off" clears it).' })
    } catch (error) {
      $.ui.log(`nord-theme: /${COMMAND} not available (${String(error)})`)
    }
    await apply($)

    return next(e)
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    if (e.args.trim().toLowerCase() === 'off') {
      await $.theme.clear()

      return { text: 'Nord cleared for this session.' }
    }

    return { text: await apply($) }
  })
}
