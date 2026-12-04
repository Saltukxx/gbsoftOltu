/** @type {import('tailwindcss').Config} */

/*
 * Kupon ve Mühür — Oltu Belediyesi operasyon platformu
 *
 * Kurum laciverti owns the shell and every rule, coupon white sits on a cool
 * stock ground, mühür kırmızısı is reserved for critical / void / the one
 * primary action, karbon moru inks every filled figure.
 *
 * The stock Tailwind scales the pages already use (gray, blue, red, purple…)
 * are remapped onto this palette so every screen speaks the same world;
 * page code should prefer the named roles (navy, stamp, carbon, stock).
 */

const navy = {
  50: '#F1F3F8',
  100: '#E1E5EF',
  200: '#C3CADC',
  300: '#98A3C0',
  400: '#6B7899',
  500: '#4A5779',
  600: '#33406A',
  700: '#243259',
  800: '#182548',
  900: '#0E1C40',
  950: '#091330',
}

const stamp = {
  50: '#FCEEEE',
  100: '#F8D9DA',
  200: '#F0B1B3',
  300: '#E47F83',
  400: '#D54B51',
  500: '#C4262E',
  600: '#AE1F27',
  700: '#921A21',
  800: '#73161B',
  900: '#5A1317',
}

const carbon = {
  50: '#F4F1F9',
  100: '#E7E1F2',
  200: '#D1C6E6',
  300: '#B1A0D3',
  400: '#8C74BA',
  500: '#6B51A0',
  600: '#5A3F90',
  700: '#4B2E83',
  800: '#3D2569',
  900: '#2E1C50',
}

// Cool, slightly blue-leaning neutrals: coupon stock, rules, secondary ink.
const stock = {
  50: '#F7F7F5',
  100: '#EEEEEA',
  200: '#E2E2DD',
  300: '#CBCCC6',
  400: '#9EA1A6',
  500: '#6E7380',
  600: '#555B6B',
  700: '#3F4658',
  800: '#2A3145',
  900: '#161D33',
}

// Kept for "in order / running" states: a deep, ink-like green, never neon.
const field = {
  50: '#EEF5F0',
  100: '#D7E9DD',
  200: '#AED3BA',
  300: '#7DB592',
  400: '#4F936B',
  500: '#2F7650',
  600: '#235F40',
  700: '#1C4C34',
  800: '#163C29',
  900: '#102D1F',
}

// Warnings that are not yet critical: an ochre ink.
const ochre = {
  50: '#FBF4E6',
  100: '#F5E5C2',
  200: '#EBCB86',
  300: '#DDAE4F',
  400: '#C8922A',
  500: '#A9751A',
  600: '#8A5D13',
  700: '#6E4A10',
  800: '#55390D',
  900: '#3E2A0A',
}

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy,
        stamp,
        carbon,
        stock,
        field,
        ochre,
        coupon: '#FFFFFF',
        // Legacy names used across pages, remapped onto the world
        primary: navy,
        secondary: stock,
        gray: stock,
        slate: stock,
        blue: navy,
        indigo: navy,
        sky: navy,
        red: stamp,
        rose: stamp,
        purple: carbon,
        violet: carbon,
        green: field,
        emerald: field,
        teal: field,
        yellow: ochre,
        amber: ochre,
        orange: ochre,
      },
      fontFamily: {
        sans: ['"Sofia Sans Variable"', '"Sofia Sans"', 'system-ui', 'sans-serif'],
        cond: ['"Sofia Sans Condensed Variable"', '"Sofia Sans Condensed"', '"Sofia Sans Variable"', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      borderRadius: {
        none: '0',
        sm: '1px',
        DEFAULT: '2px',
        md: '2px',
        lg: '3px',
        xl: '3px',
        '2xl': '4px',
        '3xl': '4px',
        full: '9999px',
      },
      boxShadow: {
        sm: '0 1px 2px rgba(14, 28, 64, 0.06)',
        DEFAULT: '0 1px 3px rgba(14, 28, 64, 0.08), 0 1px 2px rgba(14, 28, 64, 0.05)',
        md: '0 4px 10px -2px rgba(14, 28, 64, 0.10), 0 2px 4px rgba(14, 28, 64, 0.05)',
        lg: '0 12px 24px -6px rgba(14, 28, 64, 0.16), 0 4px 8px rgba(14, 28, 64, 0.06)',
        xl: '0 20px 40px -10px rgba(14, 28, 64, 0.22)',
        '2xl': '0 28px 56px -14px rgba(14, 28, 64, 0.28)',
      },
      keyframes: {
        stampIn: {
          '0%': { transform: 'scale(1.35) rotate(var(--stamp-rot, 0deg))', opacity: '0' },
          '60%': { transform: 'scale(0.96) rotate(var(--stamp-rot, 0deg))', opacity: '1' },
          '100%': { transform: 'scale(1) rotate(var(--stamp-rot, 0deg))', opacity: '1' },
        },
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideIn: {
          '0%': { transform: 'translateY(-6px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
      },
      animation: {
        'stamp-in': 'stampIn 260ms cubic-bezier(0.16, 1, 0.3, 1) both',
        'fade-in': 'fadeIn 200ms ease-out',
        'slide-in': 'slideIn 220ms cubic-bezier(0.16, 1, 0.3, 1)',
      },
    },
  },
  plugins: [],
}
