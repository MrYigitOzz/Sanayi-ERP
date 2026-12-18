namespace SanayiOtoServis.Api.Data;

public sealed class TenantScope
{
    public Guid? TenantId { get; set; }
    public Guid? UserId { get; set; }
}
