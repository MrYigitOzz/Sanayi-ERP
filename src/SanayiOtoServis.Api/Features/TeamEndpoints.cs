using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

public static class TeamEndpoints
{
    private static readonly string[] Roles = ["Manager", "Advisor", "Technician", "Accountant"];

    public static void MapTeamEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("").RequireAuthorization("Shop");
        shop.MapGet("/team/technicians", async (AppDbContext db) => Results.Ok(await db.Memberships.AsNoTracking().Where(x => x.IsActive && x.Role == "Technician")
            .Join(db.Users.AsNoTracking(), m => m.UserId, u => u.Id, (m, u) => new { User = u })
            .OrderBy(x => x.User.DisplayName).Select(x => new TechnicianOptionDto(x.User.Id, x.User.DisplayName)).ToListAsync()));
        shop.MapGet("/team", async (AppDbContext db) => Results.Ok(await db.Memberships.AsNoTracking().Where(x => x.IsActive)
            .Join(db.Users.AsNoTracking(), m => m.UserId, u => u.Id, (m, u) => new { Membership = m, User = u })
            .OrderBy(x => x.Membership.Role).ThenBy(x => x.User.DisplayName)
            .Select(x => new TeamMemberDto(x.User.Id, x.User.DisplayName, x.User.Email, x.Membership.Role, x.Membership.CreatedAt)).ToListAsync())).RequireAuthorization("Manager");

        shop.MapPost("/team/invites", async (TeamInviteRequest request, AppDbContext db) =>
        {
            var email = AuthEndpoints.NormalizeEmail(request.Email);
            if (!AuthEndpoints.IsValidEmail(email) || !Roles.Contains(request.Role)) return Results.BadRequest(new { message = "Geçerli e-posta ve desteklenen ekip rolü gerekli." });
            if (await db.Users.AnyAsync(x => x.Email == email)) return Results.Conflict(new { message = "Bu e-posta zaten hesap sahibi. Mevcut hesaba üyelik eklenmesi gerekir." });
            var pending = await db.TeamInvites.AnyAsync(x => x.Email == email && x.RedeemedAt == null && x.ExpiresAt > DateTimeOffset.UtcNow);
            if (pending) return Results.Conflict(new { message = "Bu e-posta için süresi dolmamış bir davet zaten var." });
            var token = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
            var invite = new TeamInvite { Email = email, Role = request.Role, TokenHash = AuthEndpoints.HashToken(token), ExpiresAt = DateTimeOffset.UtcNow.AddDays(3) };
            db.TeamInvites.Add(invite);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/team/invites/{invite.Id}", new { invite.Id, invite.Email, invite.Role, invite.ExpiresAt, token, message = "Davet kodunu çalışanınıza güvenli bir kanaldan iletin. Kod 3 gün geçerlidir." });
        }).RequireAuthorization("Manager");

        shop.MapDelete("/team/{userId:guid}", async (Guid userId, AppDbContext db, TenantScope scope) =>
        {
            if (scope.UserId == userId) return Results.Conflict(new { message = "Kendi yönetici üyeliğinizi buradan kaldıramazsınız." });
            var membership = await db.Memberships.SingleOrDefaultAsync(x => x.UserId == userId && x.IsActive);
            if (membership is null) return Results.NotFound();
            if (membership.Role == "Owner") return Results.Conflict(new { message = "İşletme sahibi üyeliği kaldırılamaz." });
            membership.IsActive = false;
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Manager");
    }
}

public sealed record TeamMemberDto(Guid UserId, string DisplayName, string Email, string Role, DateTimeOffset JoinedAt);
public sealed record TechnicianOptionDto(Guid UserId, string DisplayName);
public sealed record TeamInviteRequest(string Email, string Role);