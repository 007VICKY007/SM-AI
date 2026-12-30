import { All, Controller, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { RemoteMcpService } from '@gitroom/backend/services/control-center/remote-mcp.service';

@ApiTags('SMCC-AI Remote MCP')
@Controller('smcc-mcp')
export class RemoteMcpController {
  constructor(private readonly remoteMcp: RemoteMcpService) {}

  @All()
  async handleMcp(@Req() req: Request, @Res() res: Response) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key, mcp-session-id, Accept');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    // Streamable HTTP requires Accept header to include application/json and text/event-stream
    if (!req.headers.accept || !req.headers.accept.includes('text/event-stream')) {
      req.headers.accept = 'application/json, text/event-stream';
    }

    try {
      await this.remoteMcp.handleStreamableHttp(req, res);
    } catch (err: any) {
      const status = err?.status || err?.getStatus?.() || 500;
      if (!res.headersSent) {
        res.status(status).json({
          jsonrpc: '2.0',
          error: { code: status === 401 ? -32001 : -32603, message: err?.message || 'MCP request failed' },
          id: null,
        });
      }
    }
  }
}
