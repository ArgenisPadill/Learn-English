// Avatar de Sine (CA-09): retrato oficial del tutor, de la propuesta
// visual aprobada (19:11). Se usa solo la imagen oficial; nunca se
// inventa una imagen de Sine.
export function SineAvatar({ size = 40 }: { size?: number }) {
  return (
    <img
      src="/assets/sine/tutor-sine.jpg"
      alt="Sine, el tutor de Learn English"
      width={size}
      height={size}
      className="rounded-full object-contain bg-surface-2"
      style={{ width: size, height: size }}
    />
  );
}
