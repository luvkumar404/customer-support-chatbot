export function GET() {
  return new Response(
    'window.ui = SwaggerUIBundle({url:"/api/docs/openapi.json",dom_id:"#swagger-ui",validatorUrl:null,persistAuthorization:false,withCredentials:true});',
    {
      headers: {
        "Content-Type": "application/javascript",
        "Cache-Control": "public, max-age=3600",
      },
    },
  );
}
