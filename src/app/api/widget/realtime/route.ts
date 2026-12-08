import { api } from "@/lib/api";
import { widgetRequest } from "@/lib/widget-request";
import { authenticateWidget } from "@/server/services/widget.service";
import { signCustomerSocketToken } from "@/lib/live-token";
import { getLiveEnv } from "@/lib/live-env";
export async function POST(request: Request) {
  return api(async () => {
    const claims = await authenticateWidget(
      await widgetRequest(request, "read"),
    );
    return {
      token: signCustomerSocketToken(claims),
      url: getLiveEnv().SOCKET_PUBLIC_URL,
    };
  });
}
