import AuthPage from "@/features/auth/auth-page";
export default function Page(props: { searchParams: Promise<{ next?: string }> }) {
  return <AuthPage mode="register" {...props} />;
}
