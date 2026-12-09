export default function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} className="mt-2 text-[0.9375rem] text-vermilion">
      {message}
    </p>
  )
}
