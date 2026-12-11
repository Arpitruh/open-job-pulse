/** Original static organic color-field artwork, inspired by the reference's visual language. */
export default function PulseColorField({ className = "" }: { className?: string }) {
  return <svg aria-hidden="true" focusable="false" className={`pulse-color-field ${className}`} viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
    <path fill="#e95ba7" d="M0 0h1440v900H0z"/>
    <path fill="#a35ad8" d="M0 0h1290c75 290-159 414-145 636 8 114 89 193 170 264H0Z"/>
    <path fill="#bedd49" d="M0 0h875C628 84 350 91 246 258 91 511 157 705 0 900Z"/>
    <path fill="#7166ed" d="M465 160C712 78 879 32 1045 0h199c-23 180-149 285-198 463-43 157-42 283-169 437H144C206 784 140 621 221 451c55-116 87-238 244-291Z"/>
    <path fill="#6485ef" d="M255 702c-28-181 100-398 266-465 141-57 170 100 311 35 93-43 166-169 250-154 118 21 65 245 2 365 100-70 204-58 180 66-34 170-133 271-217 351H316c-46-49 61-149 89-185-73 50-132 49-150-13Z"/>
  </svg>;
}
